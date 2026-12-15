import { Pool, PoolClient } from "pg";
import { AdvanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import type { FreightDataset, FreightRecord } from "@/lib/freight-parser";
import { FREIGHT_ROW_PREFIX, freightToJobRecord } from "@/lib/freight-parser";
import { classifyJob } from "@/domain/jobs/job-status";
import { diffStages, fetchJobStages, insertStageChanges, stageOf } from "@/lib/stage-log";
import type { SoaData, SoaSnapshot } from "@/lib/soa-parser";

let pool: Pool | null = null;
let localPool: Pool | null = null;

export function getDbPool(): Pool | null {
  const connStr = process.env.DATABASE_URL || process.env.DATABASE_URL_WEB;
  if (!connStr) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: connStr,
      ssl: { rejectUnauthorized: false },
      max: 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });
    pool.on("error", (err) => {
      console.error("[DB] Idle cloud pool client error:", err.message);
    });
  }
  return pool;
}

export function getLocalDbPool(): Pool | null {
  if (process.env.VERCEL) return null;
  const connStr = process.env.DATABASE_URL_LOCAL;
  if (!connStr) return null;
  if (!localPool) {
    localPool = new Pool({
      connectionString: connStr,
      connectionTimeoutMillis: 2500,
      idleTimeoutMillis: 30000,
      max: 5,
    });
    localPool.on("error", (err) => {
      console.warn("[DB] Idle local pool client error:", err.message);
    });
  }
  return localPool;
}

function sanitizeDate(d: unknown): string | null {
  if (!d) return null;
  const s = String(d).trim();
  if (!s || s === "null" || s === "undefined") return null;
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    let y = parseInt(m[1], 10);
    if (y > 2400) y -= 543;
    const mo = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (y >= 1990 && y <= 2050 && mo >= 1 && mo <= 12 && day >= 1 && day <= 31) {
      const check = new Date(Date.UTC(y, mo - 1, day));
      if (check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === day) {
        return `${y}-${String(mo).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
  }
  return null;
}

function sanitizeNum(n: unknown): number | null {
  if (n === null || n === undefined || n === "") return null;
  const num = Number(n);
  return isNaN(num) ? null : num;
}

const JOB_SELECT_SQL = `
  SELECT 
    id,
    job_no AS "jobNo",
    service,
    service_label AS "serviceLabel",
    status,
    status_detail AS "statusDetail",
    status_raw AS "statusRaw",
    customer,
    consignee,
    bl,
    mbl,
    hbl,
    join_no AS "joinNo",
    update_status AS "updateStatus",
    to_char(etd, 'YYYY-MM-DD') AS etd,
    to_char(eta, 'YYYY-MM-DD') AS eta,
    to_char(job_date, 'YYYY-MM-DD') AS "jobDate",
    month,
    year,
    draft_customs AS "draftCustoms",
    advance_doc AS "advanceDoc",
    do_released AS "doReleased",
    customs_filed AS "customsFiled",
    cleared,
    to_char(draft_date, 'YYYY-MM-DD') AS "draftDate",
    to_char(customs_date, 'YYYY-MM-DD') AS "customsDate",
    to_char(do_date, 'YYYY-MM-DD') AS "doDate",
    to_char(clear_date, 'YYYY-MM-DD') AS "clearDate",
    to_char(advance_date, 'YYYY-MM-DD') AS "advanceDate",
    remark,
    source_sheet AS "sourceSheet",
    source_row AS "sourceRow",
    running_no AS "runningNo",
    version,
    next_action AS "nextAction",
    age_days AS "ageDays",
    flags,
    invoice_no AS "invoiceNo",
    declaration_no AS "declarationNo",
    container_type AS "containerType",
    gross_weight AS "grossWeight",
    cbm,
    commodity,
    cs_name AS "csName",
    data_source AS "dataSource"
  FROM public.jobs
`;

/** คอลัมน์ที่เพิ่มด้วย sql/migrations/2026-11-30_jobs_shipping_fields.sql — ฐานที่ยังไม่รันจะข้าม */
const SHIPPING_COLS: Array<[column: string, field: keyof JobRecord]> = [
  ["vessel", "vessel"],
  ["feeder", "feeder"],
  ["carrier", "carrier"],
  ["flight_no", "flightNo"],
  ["flight_time", "flightTime"],
  ["customs_status", "customsStatus"],
];

const CUSTOMS_CODES = ["0109", "0209", "0309", "0409"];
const shippingColsCache = new WeakMap<Pool, { value: boolean; checkedAt: number }>();

async function hasShippingColumns(p: Pool): Promise<boolean> {
  const cached = shippingColsCache.get(p);
  // พบแล้วจำถาวร ยังไม่พบให้ตรวจใหม่ทุก 1 นาที
  if (cached && (cached.value || Date.now() - cached.checkedAt < 60_000)) return cached.value;
  try {
    const res = await p.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'jobs' AND column_name = ANY($1)`,
      [SHIPPING_COLS.map(([c]) => c)]
    );
    const value = res.rows.length === SHIPPING_COLS.length;
    shippingColsCache.set(p, { value, checkedAt: Date.now() });
    return value;
  } catch {
    return false;
  }
}

async function jobSelectSql(p: Pool): Promise<string> {
  if (!(await hasShippingColumns(p))) return JOB_SELECT_SQL;
  const extra = SHIPPING_COLS.map(([column, field]) =>
    // customs_status ใช้ชื่ออื่นก่อน เพื่อรวมกับค่าที่อนุมานใน mapPostgresJobRow
    `${column} AS "${field === "customsStatus" ? "storedCustomsStatus" : field}"`
  ).join(",\n    ");
  return JOB_SELECT_SQL.replace("FROM public.jobs", `, ${extra}\n  FROM public.jobs`);
}

function mapPostgresJobRow(raw: any): JobRecord {
  const { storedCustomsStatus, ...row } = raw;
  for (const [, field] of SHIPPING_COLS) {
    if (row[field] === null || row[field] === "") delete row[field];
  }
  return {
    ...row,
    customsStatus: CUSTOMS_CODES.includes(String(storedCustomsStatus || ""))
      ? String(storedCustomsStatus)
      : ["0109", "0209", "0309", "0409"].includes(String(row.updateStatus || ""))
      ? String(row.updateStatus)
      : row.cleared || row.status === "Completed"
      ? "0409"
      : row.customsFiled || Boolean(row.declarationNo)
      ? "0309"
      : undefined,
    grossWeight: row.grossWeight ? Number(row.grossWeight) : 0,
    cbm: row.cbm ? Number(row.cbm) : 0,
    flags: Array.isArray(row.flags) ? row.flags : [],
  } as JobRecord;
}

export async function fetchJobsFromPostgres(): Promise<JobRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${await jobSelectSql(p)} ORDER BY id ASC;`);
    return res.rows.map(mapPostgresJobRow);
  } catch (err) {
    console.warn("[DB] Failed to fetch jobs from PostgreSQL:", err);
    return null;
  }
}

export async function fetchJobByNoFromPostgres(jobNo: string): Promise<JobRecord | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${await jobSelectSql(p)} WHERE job_no = $1 LIMIT 1;`, [jobNo]);
    return res.rows[0] ? mapPostgresJobRow(res.rows[0]) : null;
  } catch (err) {
    console.warn("[DB] Failed to fetch single job from PostgreSQL:", err);
    return null;
  }
}

/** ทุกแถวที่ใช้เลขงานเดียวกัน (job_no ไม่ unique) — null = อ่านฐานข้อมูลไม่ได้ */
export async function fetchJobRowsByNoFromPostgres(jobNo: string): Promise<JobRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`${await jobSelectSql(p)} WHERE job_no = $1 ORDER BY id ASC;`, [jobNo]);
    return res.rows.map(mapPostgresJobRow);
  } catch (err) {
    console.warn("[DB] Failed to fetch job rows from PostgreSQL:", err);
    return null;
  }
}

export async function fetchTransportFromPostgres(): Promise<TransportRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    await ensureTransportColumns(p);
    const res = await p.query(`
      SELECT
        trip_no AS "tripNo",
        trip_no AS "transportNo",
        job_no AS "jobNo",
        customer,
        driver,
        COALESCE(driver_name, driver) AS "driverName",
        transporter,
        plate_no AS "plateNo",
        truck_type AS "truckType",
        truck_type AS "container",
        pickup_location AS "pickupLocation",
        pickup_date AS "pickupDate",
        delivery_location AS "deliveryLocation",
        deliver_date AS "deliverDate",
        deliver_date AS "deliver",
        return_depot AS "returnDepot",
        status,
        pod,
        NULLIF(join_no, '') AS "joinNo",
        NULLIF(delivery_by, '') AS "deliveryBy",
        NULLIF(delivery_request_date, '') AS "deliveryRequestDate",
        NULLIF(delivery_actual_date, '') AS "deliveryActualDate",
        NULLIF(invoice_no, '') AS "invoiceNo",
        NULLIF(erp_status, '') AS "erpStatus"
      FROM public.transport_trips
      ORDER BY trip_no ASC;
    `);
    return res.rows as TransportRecord[];
  } catch (err) {
    console.warn("[DB] Failed to fetch transport from PostgreSQL:", err);
    return null;
  }
}

export async function fetchAdvancesFromPostgres(): Promise<AdvanceRecord[] | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const res = await p.query(`
      SELECT
        adv_no AS "advNo",
        COALESCE(job_no, '') AS "jobNo",
        NULLIF(join_no, '') AS "joinNo",
        NULLIF(obl, '') AS obl,
        NULLIF(hbl, '') AS hbl,
        COALESCE(customer, '') AS customer,
        COALESCE(pay_to, '') AS "payTo",
        COALESCE(branch, '') AS branch,
        COALESCE(TO_CHAR(adv_date, 'YYYY-MM-DD'), '') AS "advDate",
        COALESCE(amount, 0)::float8 AS amount,
        COALESCE(company_receipt, 0)::float8 AS "companyReceipt",
        COALESCE(customer_receipt, 0)::float8 AS "customerReceipt",
        COALESCE(no_receipt, 0)::float8 AS "noReceipt",
        COALESCE(cleared, 0)::float8 AS cleared,
        COALESCE(diff, 0)::float8 AS diff,
        COALESCE(clear_no, '') AS "clearNo",
        TO_CHAR(clear_date, 'YYYY-MM-DD') AS "clearDate",
        NULLIF(rec_pay_doc_no, '') AS "recPayDocNo",
        NULLIF(status_raw, '') AS "statusRaw",
        NULLIF(batch_adv_no, '') AS "batchAdvNo",
        NULLIF(batch_adv_status, '') AS "batchAdvStatus",
        COALESCE(shipping, '') AS shipping,
        COALESCE(age_days, 0) AS "ageDays",
        COALESCE(state, 'pending') AS state,
        COALESCE(note, '') AS note
      FROM public.advances
      ORDER BY adv_date DESC NULLS LAST, adv_no DESC;
    `);
    return res.rows as AdvanceRecord[];
  } catch (err) {
    console.warn("[DB] Failed to fetch advances from PostgreSQL:", err);
    return null;
  }
}

export async function updateJobInPostgres(
  jobNo: string,
  patch: Partial<JobRecord>,
  rowId?: string
): Promise<boolean> {
  const p = getDbPool();
  if (!p) return false;

  const fieldMap: Record<string, string> = {
    updateStatus: "update_status",
    status: "status",
    statusDetail: "status_detail",
    statusRaw: "status_raw",
    remark: "remark",
    version: "version",
    etd: "etd",
    eta: "eta",
    draftDate: "draft_date",
    customsDate: "customs_date",
    doDate: "do_date",
    clearDate: "clear_date",
    advanceDate: "advance_date",
    customer: "customer",
    bl: "bl",
    mbl: "mbl",
    hbl: "hbl",
    invoiceNo: "invoice_no",
    declarationNo: "declaration_no",
    containerType: "container_type",
    consignee: "consignee",
    jobDate: "job_date",
    draftCustoms: "draft_customs",
    advanceDoc: "advance_doc",
    doReleased: "do_released",
    customsFiled: "customs_filed",
    cleared: "cleared",
  };

  const setClauses: string[] = [];
  const values: any[] = [];
  let paramIdx = 1;

  const effectivePatch: Partial<JobRecord> = { ...patch };
  if (effectivePatch.customer !== undefined && effectivePatch.consignee === undefined) {
    effectivePatch.consignee = effectivePatch.customer;
  }

  const DATE_PATCH_KEYS = new Set([
    "etd", "eta", "jobDate", "draftDate", "customsDate", "doDate", "clearDate", "advanceDate",
  ]);
  for (const [key, val] of Object.entries(effectivePatch)) {
    if (key in fieldMap) {
      setClauses.push(`${fieldMap[key]} = $${paramIdx++}`);
      if (DATE_PATCH_KEYS.has(key)) {
        values.push(sanitizeDate(val));
      } else {
        values.push(val === "" ? null : val);
      }
    }
  }

  if (setClauses.length === 0) return false;
  setClauses.push("updated_at = CURRENT_TIMESTAMP");
  values.push(jobNo);
  // ระบุแถวด้วย id เพราะ job_no ซ้ำได้
  let whereClause = `job_no = $${paramIdx}`;
  if (rowId) {
    values.push(rowId);
    whereClause += ` AND id = $${paramIdx + 1}`;
  }

  const applyUpdate = async (poolInstance: Pool) => {
    const client = await poolInstance.connect();
    try {
      await client.query("BEGIN");
      // สถานะเดิมก่อนแก้ (ใช้บันทึก log สถานะ)
      const touchesStatus = ["status", "statusDetail", "statusRaw"].some((k) => k in effectivePatch);
      const before = touchesStatus
        ? await client.query(
            `SELECT id, status, status_detail, status_raw FROM public.jobs
              WHERE job_no = $1${rowId ? " AND id = $2" : ""} FOR UPDATE`,
            rowId ? [jobNo, rowId] : [jobNo]
          )
        : null;
      const result = await client.query(
        `UPDATE public.jobs SET ${setClauses.join(", ")} WHERE ${whereClause}`,
        values
      );
      // ต้องแก้แถวเดียวเท่านั้น
      if (result.rowCount !== 1) {
        await client.query("ROLLBACK");
        return false;
      }
      if (before && before.rows.length === 1) {
        const r = before.rows[0];
        const prev = stageOf(r.status, r.status_detail, r.status_raw);
        const next = stageOf(
          effectivePatch.status ?? r.status,
          effectivePatch.statusDetail ?? r.status_detail,
          effectivePatch.statusRaw ?? r.status_raw
        );
        if (prev !== next) {
          await insertStageChanges(client, [{ key: String(r.id), prev, next, source: "web_edit" }]);
        }
      }

      for (const [key, val] of Object.entries(effectivePatch)) {
        if (key in fieldMap && key !== "version") {
          await client.query(
            `INSERT INTO public.job_history (job_no, field_name, new_value, source_file, changed_at)
             VALUES ($1, $2, $3, 'web_edit', CURRENT_TIMESTAMP)`,
            [jobNo, key, String(val ?? "")]
          );
        }
      }

      await client.query("COMMIT");
      return true;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("[DB] update error:", err);
      return false;
    } finally {
      client.release();
    }
  };

  const successCloud = await applyUpdate(p);

  // Best effort sync to local LAN PostgreSQL if reachable
  const localP = getLocalDbPool();
  if (localP) {
    applyUpdate(localP).catch(() => {});
  }

  return successCloud;
}

const JOB_COLS = [
  "id", "job_no", "service", "service_label", "status", "status_detail", "status_raw",
  "customer", "consignee", "bl", "mbl", "hbl", "join_no", "update_status",
  "etd", "eta", "job_date", "month", "year",
  "draft_customs", "advance_doc", "do_released", "customs_filed", "cleared",
  "draft_date", "customs_date", "do_date", "clear_date", "advance_date",
  "remark", "source_sheet", "source_row", "running_no", "version",
  "next_action", "age_days", "flags", "invoice_no", "declaration_no", "container_type",
  "gross_weight", "cbm", "commodity", "cs_name", "data_source"
];

/** รหัสแถวงานที่ใช้เป็น primary key (เหมือนกันทั้งตอนบันทึกและตอนเก็บ log สถานะ) */
function jobRowId(j: JobRecord, idx: number): string {
  return j.id || `${j.month || "M"}_${j.sourceRow || (idx + 1)}_${j.jobNo || "UNKNOWN"}`;
}

async function executeJobsUpsertOnPool(poolInstance: Pool, jobs: JobRecord[], chunkSize = 100): Promise<number> {
  // Deduplicate by primary key `id` to prevent PostgreSQL "ON CONFLICT DO UPDATE command cannot affect row a second time"
  const dedupedMap = new Map<string, JobRecord>();
  jobs.forEach((j, idx) => {
    const rowId = jobRowId(j, idx);
    dedupedMap.set(rowId, { ...j, id: rowId });
  });
  const uniqueJobs = Array.from(dedupedMap.values());

  const withShipping = await hasShippingColumns(poolInstance);
  const shipping = withShipping ? SHIPPING_COLS : [];
  const columns = [...JOB_COLS, ...shipping.map(([c]) => c)];

  const client: PoolClient = await poolInstance.connect();
  let totalProcessed = 0;

  try {
    await client.query("BEGIN");

    for (let i = 0; i < uniqueJobs.length; i += chunkSize) {
      const chunk = uniqueJobs.slice(i, i + chunkSize);
      const valueRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const j of chunk) {
        const rowId = j.id;
        const rowPlaceholders: string[] = [];
        const rowVals = [
          rowId,
          j.jobNo || "UNKNOWN",
          j.service || "SEA Import",
          j.serviceLabel || j.service || "SEA Import",
          j.status || "In Progress",
          j.statusDetail || "",
          j.statusRaw || "",
          j.customer || "",
          j.consignee || "",
          j.bl || "",
          j.mbl || "",
          j.hbl || "",
          j.joinNo || "",
          j.updateStatus || j.customsStatus || "",
          sanitizeDate(j.etd),
          sanitizeDate(j.eta),
          sanitizeDate(j.jobDate),
          j.month || "",
          sanitizeNum(j.year),
          Boolean(j.draftCustoms),
          Boolean(j.advanceDoc),
          Boolean(j.doReleased),
          Boolean(j.customsFiled),
          Boolean(j.cleared),
          sanitizeDate(j.draftDate),
          sanitizeDate(j.customsDate),
          sanitizeDate(j.doDate),
          sanitizeDate(j.clearDate),
          sanitizeDate(j.advanceDate),
          j.remark || "",
          j.sourceSheet || "",
          sanitizeNum(j.sourceRow),
          sanitizeNum(j.runningNo),
          sanitizeNum(j.version) || 1,
          j.nextAction || "",
          sanitizeNum(j.ageDays),
          JSON.stringify(Array.isArray(j.flags) ? j.flags : []),
          j.invoiceNo || "",
          j.declarationNo || "",
          j.containerType || "",
          sanitizeNum(j.grossWeight),
          sanitizeNum(j.cbm),
          j.commodity || "",
          j.csName || "",
          j.dataSource || "upload",
          ...shipping.map(([, field]) => String(j[field] ?? ""))
        ];

        for (const val of rowVals) {
          rowPlaceholders.push(`$${pIdx++}`);
          params.push(val);
        }
        valueRows.push(`(${rowPlaceholders.join(", ")})`);
      }

      const updateSet = columns
        .filter((c) => c !== "id")
        .map((c) =>
          shipping.some(([s]) => s === c)
            ? // ค่าว่างจากต้นทางต้องไม่ล้างข้อมูลเดิม
              `${c} = COALESCE(NULLIF(EXCLUDED.${c}, ''), public.jobs.${c})`
            : `${c} = EXCLUDED.${c}`
        )
        .join(", ") + ", updated_at = CURRENT_TIMESTAMP";

      const query = `
        INSERT INTO public.jobs (${columns.join(", ")})
        VALUES ${valueRows.join(",\n")}
        ON CONFLICT (id) DO UPDATE SET
          ${updateSet};
      `;

      await client.query(query, params);
      totalProcessed += chunk.length;
    }

    await client.query("COMMIT");
    return totalProcessed;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function upsertJobsToPostgres(
  jobs: JobRecord[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (!jobs || jobs.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };

  try {
    // อ่านสถานะเดิมก่อนบันทึก เพื่อเก็บ log การเปลี่ยนสถานะ (deduplicate ตาม jobRowId ก่อนกัน log ซ้ำ)
    const keyedMap = new Map<string, { key: string; stage: ReturnType<typeof classifyJob> }>();
    jobs.forEach((j, idx) => {
      const key = jobRowId(j, idx);
      keyedMap.set(key, { key, stage: classifyJob(j) });
    });
    const keyed = Array.from(keyedMap.values());
    const before = await fetchJobStages(p, keyed.map((k) => k.key)).catch((err) => {
      console.warn("[DB] stage log read warning:", err?.message);
      return null;
    });

    const total = await executeJobsUpsertOnPool(p, jobs);

    if (before) {
      await insertStageChanges(p, diffStages(before, keyed, "upload")).catch((err) => {
        console.warn("[DB] stage log write warning:", err?.message);
      });
    }
    
    // Also sync to local LAN PostgreSQL if accessible
    const localP = getLocalDbPool();
    if (localP) {
      executeJobsUpsertOnPool(localP, jobs).catch((err) => {
        console.warn("[DB] Local LAN postgres jobs sync warning:", err?.message);
      });
    }

    return { success: true, total };
  } catch (err: any) {
    console.error("[DB] upsertJobsToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  }
}

const TRANSPORT_COLS = [
  "trip_no", "job_no", "customer", "driver", "truck_type", "deliver_date", "status", "pod",
  "driver_name", "transporter", "plate_no", "pickup_location", "pickup_date", "delivery_location", "return_depot",
  "join_no", "delivery_by", "delivery_request_date", "delivery_actual_date", "invoice_no", "erp_status"
];

/** ตรวจคอลัมน์ Transport Performance แบบ read-only ก่อน (หลีกเลี่ยง ALTER TABLE ACCESS EXCLUSIVE lock ทุก cold start) */
const EXTRA_TRANSPORT_COLS = ["join_no", "delivery_by", "delivery_request_date", "delivery_actual_date", "invoice_no", "erp_status"];
const transportSchemaReady = new WeakMap<Pool, Promise<void>>();
function ensureTransportColumns(poolInstance: Pool): Promise<void> {
  let ready = transportSchemaReady.get(poolInstance);
  if (!ready) {
    ready = poolInstance
      .query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'transport_trips' AND column_name = ANY($1::text[])`,
        [EXTRA_TRANSPORT_COLS]
      )
      .then(async (res) => {
        if (res.rows.length >= EXTRA_TRANSPORT_COLS.length) return;
        await poolInstance.query(`
          ALTER TABLE public.transport_trips
            ADD COLUMN IF NOT EXISTS join_no TEXT,
            ADD COLUMN IF NOT EXISTS delivery_by TEXT,
            ADD COLUMN IF NOT EXISTS delivery_request_date TEXT,
            ADD COLUMN IF NOT EXISTS delivery_actual_date TEXT,
            ADD COLUMN IF NOT EXISTS invoice_no TEXT,
            ADD COLUMN IF NOT EXISTS erp_status TEXT;
        `);
      })
      .catch((err) => {
        transportSchemaReady.delete(poolInstance);
        throw err;
      });
    transportSchemaReady.set(poolInstance, ready);
  }
  return ready;
}

async function executeTransportUpsertOnPool(poolInstance: Pool, trips: any[], chunkSize = 100): Promise<number> {
  // Deduplicate by primary key `trip_no` to prevent PostgreSQL "ON CONFLICT DO UPDATE command cannot affect row a second time"
  const dedupedTripsMap = new Map<string, any>();
  for (const t of trips) {
    const tripNo = (t.tripNo || t.transportNo || "").trim();
    if (tripNo) dedupedTripsMap.set(tripNo, t);
  }
  const uniqueTrips = Array.from(dedupedTripsMap.values());

  await ensureTransportColumns(poolInstance);
  const client: PoolClient = await poolInstance.connect();
  let totalProcessed = 0;

  try {
    await client.query("BEGIN");

    for (let i = 0; i < uniqueTrips.length; i += chunkSize) {
      const chunk = uniqueTrips.slice(i, i + chunkSize);
      const valueRows: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      for (const t of chunk) {
        const tripNo = (t.tripNo || t.transportNo || "").trim();
        if (!tripNo) continue;

        const placeholders: string[] = [];
        const rowVals = [
          tripNo,
          t.jobNo || "",
          t.customer || "",
          t.driver || t.driverName || "",
          t.truckType || t.container || "",
          t.deliverDate || t.deliver || null,
          t.status || "",
          t.pod || "",
          t.driverName || t.driver || "",
          t.transporter || "",
          t.plateNo || "",
          t.pickupLocation || "",
          t.pickupDate || null,
          t.deliveryLocation || "",
          t.returnDepot || "",
          t.joinNo || "",
          t.deliveryBy || "",
          t.deliveryRequestDate || null,
          t.deliveryActualDate || null,
          t.invoiceNo || "",
          t.erpStatus || ""
        ];

        for (const v of rowVals) {
          placeholders.push(`$${pIdx++}`);
          params.push(v);
        }
        valueRows.push(`(${placeholders.join(", ")})`);
      }

      if (valueRows.length === 0) continue;

      // ค่าว่างจากไฟล์ต้องไม่ล้างข้อมูลเดิม (เช่น ทะเบียนรถ) และเที่ยวที่ยกเลิกไว้ไม่ถูกเปลี่ยนสถานะ
      const updateSet = TRANSPORT_COLS
        .filter((c) => c !== "trip_no")
        .map((c) =>
          c === "status"
            ? `status = CASE WHEN public.transport_trips.status = 'ยกเลิก' THEN public.transport_trips.status ELSE COALESCE(NULLIF(EXCLUDED.status, ''), public.transport_trips.status) END`
            : `${c} = COALESCE(NULLIF(EXCLUDED.${c}, ''), public.transport_trips.${c})`
        )
        .join(", ") + ", updated_at = CURRENT_TIMESTAMP";

      const query = `
        INSERT INTO public.transport_trips (${TRANSPORT_COLS.join(", ")})
        VALUES ${valueRows.join(",\n")}
        ON CONFLICT (trip_no) DO UPDATE SET
          ${updateSet};
      `;

      await client.query(query, params);
      totalProcessed += valueRows.length;
    }

    await client.query("COMMIT");
    return totalProcessed;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function upsertTransportToPostgres(
  trips: any[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (!trips || trips.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };

  try {
    const total = await executeTransportUpsertOnPool(p, trips);

    const localP = getLocalDbPool();
    if (localP) {
      executeTransportUpsertOnPool(localP, trips).catch((err) => {
        console.warn("[DB] Local LAN postgres transport sync warning:", err?.message);
      });
    }

    return { success: true, total };
  } catch (err: any) {
    console.error("[DB] upsertTransportToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  }
}

/* ============================================================================
 * AIR / OCEAN FREIGHT (public.freight_jobs + public.freight_imports)
 * ตารางสร้างด้วย sql/migrations/2026-12-01_freight_jobs.sql
 * ============================================================================ */

/** null = ไม่มีฐานข้อมูล / ยังไม่ได้รัน migration / อ่านไม่ได้ → ให้ผู้เรียกใช้ไฟล์สำรอง */
export async function fetchFreightFromPostgres(): Promise<FreightDataset | null> {
  const p = getDbPool();
  if (!p) return null;
  try {
    const [jobsRes, importRes] = await Promise.all([
      p.query(`SELECT data FROM public.freight_jobs ORDER BY job_date DESC NULLS LAST, job_no DESC`),
      p.query(`SELECT imported_at, sources FROM public.freight_imports ORDER BY imported_at DESC LIMIT 1`),
    ]);
    const last = importRes.rows[0];
    return {
      records: jobsRes.rows.map((r) => r.data as FreightRecord),
      generatedAt: last ? new Date(last.imported_at).toISOString() : "",
      sources: last?.sources ?? [],
    };
  } catch (err: any) {
    console.warn("[DB] fetchFreightFromPostgres:", err?.message);
    return null;
  }
}

/**
 * บันทึกชุดข้อมูล Freight ทั้งชุด (ผู้เรียกส่งชุดที่รวมแล้ว) ภายใน transaction เดียว:
 * upsert ทุกงาน แล้วเอางานที่ไม่อยู่ในชุดใหม่ออก — ถ้าขั้นใดล้มเหลวจะย้อนกลับทั้งหมด
 */
export async function replaceFreightInPostgres(
  dataset: FreightDataset
): Promise<{ success: boolean; total: number; error?: string }> {
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };
  if (dataset.records.length === 0) return { success: false, total: 0, error: "ชุดข้อมูลว่าง ไม่บันทึกทับ" };
  let client: PoolClient | null = null;
  try {
    client = await p.connect();
    await client.query("BEGIN");
    // สถานะ Freight เดิม เพื่อเก็บ log การเปลี่ยนสถานะ
    const freightStage = (r: FreightRecord) => classifyJob(freightToJobRecord(r));
    const prevRes = await client.query(`SELECT job_no, data FROM public.freight_jobs`);
    const beforeStages = new Map(
      prevRes.rows
        .filter((r) => r.data && typeof r.data === "object")
        .map((r) => [`${FREIGHT_ROW_PREFIX}${r.job_no}`, freightStage(r.data as FreightRecord)] as const)
    );
    // Deduplicate by primary key `job_no` before chunked ON CONFLICT DO UPDATE
    const uniqueRecords = Array.from(new Map(dataset.records.map((r) => [r.jobNo, r])).values());
    const stageChanges = diffStages(
      beforeStages,
      uniqueRecords.map((r) => ({ key: `${FREIGHT_ROW_PREFIX}${r.jobNo}`, stage: freightStage(r) })),
      "freight_upload"
    );
    const CHUNK = 200;
    for (let i = 0; i < uniqueRecords.length; i += CHUNK) {
      const chunk = uniqueRecords.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const rows = chunk.map((r, k) => {
        const b = k * 6;
        values.push(r.jobNo, r.mode, sanitizeDate(r.jobDate), r.customer || null, r.status || null, JSON.stringify(r));
        return `($${b + 1}, $${b + 2}, $${b + 3}::date, $${b + 4}, $${b + 5}, $${b + 6}::jsonb, now())`;
      });
      await client.query(
        `INSERT INTO public.freight_jobs (job_no, mode, job_date, customer, status, data, updated_at)
         VALUES ${rows.join(",")}
         ON CONFLICT (job_no) DO UPDATE SET
           mode = EXCLUDED.mode, job_date = EXCLUDED.job_date, customer = EXCLUDED.customer,
           status = EXCLUDED.status, data = EXCLUDED.data, updated_at = now()`,
        values
      );
    }
    await client.query(`DELETE FROM public.freight_jobs WHERE NOT (job_no = ANY($1::text[]))`, [
      uniqueRecords.map((r) => r.jobNo),
    ]);
    await client.query(`INSERT INTO public.freight_imports (sources, job_count) VALUES ($1::text[], $2)`, [
      dataset.sources,
      uniqueRecords.length,
    ]);
    await insertStageChanges(client, stageChanges);
    await client.query("COMMIT");
    return { success: true, total: uniqueRecords.length };
  } catch (err: any) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("[DB] replaceFreightInPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  } finally {
    client?.release();
  }
}

/* ============================================================================
 * เงินทดรองจ่าย (public.advances) — บันทึกจากรายงาน ADVANCE REPORT
 * ============================================================================ */
const ADVANCE_COLUMNS: Array<[string, (r: AdvanceRecord) => unknown]> = [
  ["adv_no", (r) => r.advNo],
  ["job_no", (r) => r.jobNo],
  ["join_no", (r) => r.joinNo || ""],
  ["obl", (r) => r.obl || ""],
  ["hbl", (r) => r.hbl || ""],
  ["customer", (r) => r.customer],
  ["pay_to", (r) => r.payTo],
  ["branch", (r) => r.branch],
  ["adv_date", (r) => sanitizeDate(r.advDate)],
  ["amount", (r) => r.amount],
  ["company_receipt", (r) => r.companyReceipt || 0],
  ["customer_receipt", (r) => r.customerReceipt || 0],
  ["no_receipt", (r) => r.noReceipt || 0],
  ["cleared", (r) => r.cleared],
  ["diff", (r) => r.diff || 0],
  ["clear_no", (r) => r.clearNo || ""],
  ["clear_date", (r) => sanitizeDate(r.clearDate)],
  ["rec_pay_doc_no", (r) => r.recPayDocNo || ""],
  ["status_raw", (r) => r.statusRaw || ""],
  ["batch_adv_no", (r) => r.batchAdvNo || ""],
  ["batch_adv_status", (r) => r.batchAdvStatus || ""],
  ["shipping", (r) => r.shipping],
  ["age_days", (r) => r.ageDays],
  ["state", (r) => r.state],
  ["note", (r) => r.note],
];

/** เพิ่ม/อัปเดตตามเลข AV ใน transaction เดียว ไม่ลบรายการใด และไม่ทับรายการที่เคลียร์แล้วด้วยข้อมูลที่ไม่มี Clear No */
export async function upsertAdvancesToPostgres(
  records: AdvanceRecord[]
): Promise<{ success: boolean; total: number; error?: string }> {
  if (records.length === 0) return { success: true, total: 0 };
  const p = getDbPool();
  if (!p) return { success: false, total: 0, error: "No DATABASE_URL configured" };
  let client: PoolClient | null = null;
  try {
    client = await p.connect();
    await client.query("BEGIN");
    const names = ADVANCE_COLUMNS.map(([n]) => n);
    const updates = names.filter((n) => n !== "adv_no").map((n) => `${n} = EXCLUDED.${n}`).join(", ");
    const uniqueRecords = Array.from(new Map(records.map((r) => [r.advNo, r])).values());
    let total = 0;
    for (let i = 0; i < uniqueRecords.length; i += 200) {
      const values: unknown[] = [];
      const rows = uniqueRecords.slice(i, i + 200).map(
        (r) =>
          `(${ADVANCE_COLUMNS.map(([, get]) => {
            values.push(get(r));
            return `$${values.length}`;
          }).join(", ")})`
      );
      const res = await client.query(
        `INSERT INTO public.advances AS a (${names.join(", ")}) VALUES ${rows.join(", ")}
         ON CONFLICT (adv_no) DO UPDATE SET ${updates}, updated_at = now()
         WHERE COALESCE(a.clear_no, '') IN ('', '-', '—') OR EXCLUDED.clear_no <> ''`,
        values
      );
      total += res.rowCount || 0;
    }
    await client.query("COMMIT");
    return { success: true, total };
  } catch (err: any) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("[DB] upsertAdvancesToPostgres error:", err);
    return { success: false, total: 0, error: err?.message || String(err) };
  } finally {
    client?.release();
  }
}

/* ============================================================================
 * SOA — AR & AP Overseas (public.soa_snapshots)
 * ตารางสร้างด้วย sql/migrations/2026-12-03_soa_snapshots.sql
 * ============================================================================ */
const toSoaSnapshot = (r: any): SoaSnapshot => ({
  entries: r.data?.entries ?? [],
  forecast: r.data?.forecast ?? [],
  fileName: r.file_name,
  importedAt: new Date(r.imported_at).toISOString(),
});

export async function fetchSoaSnapshot(): Promise<{ ok: true; snapshot: SoaSnapshot | null } | { ok: false; error: string }> {
  const p = getDbPool();
  if (!p) return { ok: false, error: "ไม่ได้ตั้งค่าฐานข้อมูล" };
  try {
    const res = await p.query(`SELECT file_name, imported_at, data FROM public.soa_snapshots ORDER BY id DESC LIMIT 1`);
    return { ok: true, snapshot: res.rows[0] ? toSoaSnapshot(res.rows[0]) : null };
  } catch (err: any) {
    console.warn("[DB] fetchSoaSnapshot:", err?.message);
    return { ok: false, error: "อ่านข้อมูล SOA จากฐานข้อมูลไม่ได้" };
  }
}

/** เพิ่มชุดข้อมูลใหม่ (ชุดเดิมยังเก็บไว้เป็นประวัติ) */
export async function insertSoaSnapshot(
  fileName: string,
  data: SoaData
): Promise<{ ok: true; snapshot: SoaSnapshot } | { ok: false; error: string }> {
  const p = getDbPool();
  if (!p) return { ok: false, error: "ไม่ได้ตั้งค่าฐานข้อมูล" };
  try {
    const res = await p.query(
      `INSERT INTO public.soa_snapshots (file_name, data) VALUES ($1, $2::jsonb) RETURNING file_name, imported_at, data`,
      [fileName, JSON.stringify(data)]
    );
    return { ok: true, snapshot: toSoaSnapshot(res.rows[0]) };
  } catch (err: any) {
    console.error("[DB] insertSoaSnapshot:", err);
    return { ok: false, error: err?.message || String(err) };
  }
}
