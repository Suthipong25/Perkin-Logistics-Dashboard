/**
 * จับคู่แถวจากไฟล์อัปโหลดกับงานเดิม — เลขงานซ้ำได้ (เช่น แถวชิปเมนต์กับแถว Transport ใช้เลขเดียวกัน)
 * กติกา: ถ้าระบุแถวได้ไม่ชัดเจน ให้ตอบว่า ambiguous แล้วข้ามการอัปเดต ห้ามเดา
 */
import { JobRecord } from "@/types/dashboard";

export const AMBIGUOUS_NOTE =
  "⚠️ เลขงานนี้มีหลายแถวและระบุแถวไม่ได้ — ข้ามการอัปเดต กรุณาแก้จากหน้ารายละเอียดงาน";

export interface IncomingJobHints {
  bl?: string | null;
  mbl?: string | null;
  hbl?: string | null;
  invoiceNo?: string | null;
  customer?: string | null;
}

export interface JobMatch {
  job?: JobRecord;
  ambiguous: boolean;
}

export interface JobIndex {
  byNo: Map<string, JobRecord[]>;
  byJoin: Map<string, JobRecord[]>;
  byBl: Map<string, JobRecord[]>;
}

const norm = (v?: string | null) => String(v || "").toUpperCase().replace(/[^A-Z0-9ก-๙]/g, "");

export const cleanJobKey = (v?: string | null) =>
  String(v || "")
    .trim()
    .toUpperCase()
    .replace(/\s*\((SEA|AIR)\)\s*$/i, "")
    .trim();

function push(map: Map<string, JobRecord[]>, key: string, job: JobRecord) {
  if (!key) return;
  const list = map.get(key);
  if (!list) map.set(key, [job]);
  else if (!list.includes(job)) list.push(job);
}

export function buildJobIndex(jobs: JobRecord[]): JobIndex {
  const index: JobIndex = { byNo: new Map(), byJoin: new Map(), byBl: new Map() };
  for (const j of jobs) {
    push(index.byNo, cleanJobKey(j.jobNo), j);
    push(index.byJoin, cleanJobKey(j.joinNo), j);
    for (const raw of [j.bl, j.mbl, j.hbl]) {
      const upper = String(raw || "").trim().toUpperCase();
      if (upper.length >= 5) push(index.byBl, upper, j);
      const compact = norm(raw);
      if (compact.length >= 5 && compact !== upper) push(index.byBl, compact, j);
    }
  }
  return index;
}

/** เลือกหนึ่งแถวจากหลายแถว (ใช้กับรายงานชิปเมนต์ ไม่ใช่รายงานเที่ยวรถ) */
export function pickJobRow(rows: JobRecord[], hints: IncomingJobHints = {}): JobMatch {
  if (rows.length === 0) return { ambiguous: false };
  const shipments = rows.filter((j) => j.service !== "Transport");
  let pool = shipments.length > 0 ? shipments : rows;
  if (pool.length === 1) return { job: pool[0], ambiguous: false };

  const incomingBls = [hints.bl, hints.mbl, hints.hbl].map(norm).filter((v) => v.length >= 5);
  const filters: Array<(j: JobRecord) => boolean> = [
    (j) => [j.bl, j.mbl, j.hbl].map(norm).some((v) => v && incomingBls.includes(v)),
    (j) => Boolean(norm(hints.invoiceNo)) && norm(j.invoiceNo) === norm(hints.invoiceNo),
    (j) => Boolean(norm(hints.customer)) && norm(j.customer) === norm(hints.customer),
  ];
  for (const matches of filters) {
    const narrowed = pool.filter(matches);
    if (narrowed.length === 1) return { job: narrowed[0], ambiguous: false };
    if (narrowed.length > 1) pool = narrowed;
  }
  return { ambiguous: true };
}

/**
 * ค้นตามเลขงาน/เลข Join ก่อน (กลุ่มที่มีแถวชิปเมนต์มาก่อน) แล้วจึงใช้ B/L เมื่อไม่พบเลขเลย
 */
export function resolveJob(
  numberGroups: Array<JobRecord[] | undefined>,
  hints: IncomingJobHints = {},
  blGroup?: JobRecord[]
): JobMatch {
  const found = numberGroups.filter((g): g is JobRecord[] => Boolean(g && g.length));
  const chosen = found.find((g) => g.some((j) => j.service !== "Transport")) || found[0] || blGroup || [];
  return pickJobRow(chosen, hints);
}

const FREIGHT_NO = /^(SI|SE|AI|AE)\d{8}$/;

export const TEMPORARY_JOB_NOTE = "เลขชั่วคราว (FWD ยังไม่ระบุประเภทงาน) — ข้ามจนกว่าจะได้เลขจริง เช่น SHSI, SHSE";

/**
 * เลข SH + ตัวเลข 8 หลัก คืองานที่ FWD ยังไม่ระบุประเภท และจะเปลี่ยนเลขเมื่อระบุแล้ว
 * (เช่น SH26120005 → SHSI26120009) ถ้าไม่มีเลข Join หรือเอกสารใดอ้างอิงเลย ไม่นำเข้าเป็นงานใหม่
 */
export function isTemporaryJob(r: {
  jobNo?: string | null;
  joinNo?: string | null;
  bl?: string | null;
  mbl?: string | null;
  hbl?: string | null;
  invoiceNo?: string | null;
  declarationNo?: string | null;
}): boolean {
  return (
    /^SH\d{8}$/.test(cleanJobKey(r.jobNo)) &&
    ![r.joinNo, r.bl, r.mbl, r.hbl, r.invoiceNo, r.declarationNo].some((v) => norm(v))
  );
}

/**
 * งานชิปปิ้ง (เลขขึ้นต้น SH) ห้ามไปจับคู่กับแถวที่ใช้เลขงาน Freight (SI/SE/AI/AE) ผ่านเลข Join
 * เช่น SHSI26110112 (Join SI26100007) ต้องเป็นงานของตัวเอง ไม่ใช่รวมเข้าแถว SI26100007
 */
export function excludeFreightRowsForShipping(
  incomingKey: string | null | undefined,
  groups: Array<JobRecord[] | undefined>
): Array<JobRecord[] | undefined> {
  if (!/^SH/i.test(cleanJobKey(incomingKey))) return groups;
  return groups.map((g) => g?.filter((j) => !FREIGHT_NO.test(cleanJobKey(j.jobNo))));
}

/** จับคู่ด้วยเลขงาน แล้วตามด้วยเลข Join */
export function resolveByKeys(
  index: JobIndex,
  jobNo?: string | null,
  joinNo?: string | null,
  hints: IncomingJobHints = {}
): JobMatch {
  const groups = [jobNo, joinNo]
    .map(cleanJobKey)
    .filter(Boolean)
    .flatMap((k) => [index.byNo.get(k), index.byJoin.get(k)]);
  return resolveJob(excludeFreightRowsForShipping(jobNo, groups), hints);
}
