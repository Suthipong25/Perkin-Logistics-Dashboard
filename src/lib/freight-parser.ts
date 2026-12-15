/**
 * ============================================================================
 * AIR / OCEAN FREIGHT — BOOKING REPORT PARSER
 * ============================================================================
 * แปลงรายงานจากระบบ FWD เป็นรายการงาน Freight
 * - AIR  : "DAILY SHIPMENT REPORT" (คอลัมน์ HAWB / MAWB / FLIGHT) → งาน AI, AE
 * - OCEAN: "BOOKING REPORT" (คอลัมน์ HBL NO. / M-B/L / VESSEL)     → งาน SI, SE
 * - JOB SUBMITTED SUMMARY (PDF → ข้อความ) → สถานะงาน (Job Complete / Job Control)
 *
 * รายงานทั้งสองแบบใช้ 2 แถวต่อ 1 งาน (แถวบน = ข้อมูลหลัก, แถวล่าง = วันที่/เลขที่รอง)
 * รหัสงาน: SI = Ocean Import, SE = Ocean Export, AI = Air Import, AE = Air Export
 * ============================================================================
 */

import type { JobRecord } from "@/types/dashboard";
import { FREIGHT_ROW_PREFIX } from "@/domain/freight";

export type FreightMode = "SI" | "SE" | "AI" | "AE";

export const FREIGHT_MODE_META: Record<FreightMode, { label: string; short: string; transport: "air" | "ocean" }> = {
  SI: { label: "Ocean Import", short: "SI", transport: "ocean" },
  SE: { label: "Ocean Export", short: "SE", transport: "ocean" },
  AI: { label: "Air Import", short: "AI", transport: "air" },
  AE: { label: "Air Export", short: "AE", transport: "air" },
};

export interface FreightRecord {
  jobNo: string;
  mode: FreightMode;
  /** วันที่เปิดงาน ISO yyyy-mm-dd */
  jobDate: string;
  /** ลูกค้าในประเทศ (ตาม JOB SUBMITTED SUMMARY ถ้ามี) */
  customer: string;
  shipper: string;
  consignee: string;
  agent: string;
  /** สถานะจาก JOB SUBMITTED SUMMARY เช่น "Job Complete", "Job Control" หรือ "" */
  status: string;
  /** เลขที่ใบตราส่งย่อย HAWB / HBL */
  houseNo: string;
  /** เลขที่ใบตราส่งหลัก MAWB / M-B/L */
  masterNo: string;
  /** เที่ยวบิน / ชื่อเรือแม่-เที่ยว (VESSEL V.) */
  voyage: string;
  /** เรือ Feeder (FEEDER V.) — Ocean */
  feeder: string;
  /** LINER BOOKING — Ocean */
  linerBooking: string;
  /** AGENT REF. — Ocean */
  agentRef: string;
  /** CUSTOMER I/V และ CUSTOMER P/O — Ocean */
  invoiceNo: string;
  poNo: string;
  /** ท่าเรือขนถ่าย (DISCHARGE PORT) — อาจต่างจากปลายทาง เช่น LAEM CHABANG → LAT KRABANG */
  dischargePort: string;
  /** ช่อง TRANSPORT / SHIPPING = "Y" ในรายงาน Ocean */
  svcTransport: boolean;
  svcShipping: boolean;
  carrier: string;
  coload: string;
  bookingNo: string;
  origin: string;
  destination: string;
  /** วันจอง (BOOKING DATE — รายงาน Ocean) ตรงกับ OPEN DATE ใน JOB SUBMITTED SUMMARY */
  bookingDate: string;
  /** วันโหลดสินค้า (LOADING DATE — Ocean Export) */
  loadingDate: string;
  /** วันเปิดงานตาม JOB SUBMITTED SUMMARY (อาจต่างจาก jobDate เมื่องานถูกคัดลอกจากงานเดิม) */
  openDate: string;
  /** DAYS ตาม JOB SUBMITTED SUMMARY ณ วันที่ออกรายงาน */
  daysOpen: number;
  /** ISO yyyy-mm-dd */
  etd: string;
  /** เวลาออกเที่ยวบิน (Air Export) */
  etdTime: string;
  /** ISO yyyy-mm-dd */
  eta: string;
  etaTime: string;
  packages: number;
  /** น้ำหนักจริง (กก.) — Air */
  grossKg: number;
  /** น้ำหนักคิดเงิน (กก.) — Air */
  chargeKg: number;
  /** คิดเงินตามน้ำหนักปริมาตร (คอลัมน์ "V." ในรายงาน AIR) */
  chargeByVolume: boolean;
  c20: number;
  c20rf: number;
  c40: number;
  c40hq: number;
  c40rf: number;
  /** LCL (CBM) */
  lclCbm: number;
  commodity: string;
  cs: string;
  sale: string;
  remark: string;
}

export interface FreightDataset {
  records: FreightRecord[];
  generatedAt: string;
  sources: string[];
}

type Row = unknown[];

// ตัดอักขระขยะ (เช่น "ÿ" ท้ายชื่อในรายงาน) และช่องว่างซ้ำ
const s = (v: unknown) =>
  String(v ?? "")
    .replace(/[\u0000-\u001f\u007f- ÿ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const n = (v: unknown) => {
  const x = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};

/** "07/01/2026  10:45" → { date: "2026-01-07", time: "10:45" } */
export function parseThaiDmy(v: unknown): { date: string; time: string } {
  const raw = s(v);
  const m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{2}))?/);
  if (!m) return { date: "", time: "" };
  const d = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  let y = parseInt(m[3], 10);
  if (y > 2400) y -= 543;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return { date: "", time: "" };
  }
  const time = m[4] && m[4] !== "00:00" ? m[4] : "";
  return { date: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`, time };
}

const MON: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

/** "LX0087/05JAN" + ปีจากวันเปิดงาน → วันที่บิน (ISO) */
function flightDate(flight: string, jobDate: string): string {
  const m = flight.match(/\/(\d{1,2})([A-Z]{3})/i);
  if (!m || !jobDate) return "";
  const mo = MON[m[2].toUpperCase()];
  if (!mo) return "";
  let year = Number(jobDate.slice(0, 4));
  const jobMo = Number(jobDate.slice(5, 7));
  // งานเปิดปลายปีแต่บินต้นปีถัดไป หรือเปิดต้นปีแต่บินปลายปีก่อน
  if (Number(mo) < jobMo - 6) year += 1;
  else if (Number(mo) > jobMo + 6) year -= 1;
  return `${year}-${mo}-${m[1].padStart(2, "0")}`;
}

function modeOf(jobNo: string): FreightMode | null {
  const p = jobNo.slice(0, 2).toUpperCase();
  return p === "SI" || p === "SE" || p === "AI" || p === "AE" ? p : null;
}

function blank(jobNo: string, mode: FreightMode): FreightRecord {
  return {
    jobNo, mode, jobDate: "", customer: "", shipper: "", consignee: "", agent: "", status: "",
    houseNo: "", masterNo: "", voyage: "", feeder: "", linerBooking: "", agentRef: "", invoiceNo: "", poNo: "",
    dischargePort: "", svcTransport: false, svcShipping: false, carrier: "", coload: "", bookingNo: "",
    bookingDate: "", loadingDate: "",
    origin: "", destination: "", openDate: "", daysOpen: 0, etd: "", etdTime: "", eta: "", etaTime: "",
    packages: 0, grossKg: 0, chargeKg: 0, chargeByVolume: false,
    c20: 0, c20rf: 0, c40: 0, c40hq: 0, c40rf: 0, lclCbm: 0,
    commodity: "", cs: "", sale: "", remark: "",
  };
}

/** ตรวจชนิดรายงานจากแถวหัวตาราง */
export function detectReportKind(rows: Row[]): "air" | "ocean" | null {
  for (const r of rows.slice(0, 6)) {
    const cells = r.map((c) => s(c).toUpperCase());
    if (cells.includes("HAWB")) return "air";
    if (cells.includes("HBL NO.") || cells.includes("LINER BOOKING")) return "ocean";
  }
  return null;
}

/** รายงาน AIR: แถวบน [NO, JOB NO, SHIPPER, AGENT, HAWB, FLIGHT, DEST, PKGS, ACTUAL, CHARGE, CS, PICKUP, REMARK]
 *              แถวล่าง [ , JOB DATE, CONSIGNEE, , MAWB, TIME, ETA, , , , SALE, PICKUP DATE, ] */
export function parseAirReport(rows: Row[]): FreightRecord[] {
  const out: FreightRecord[] = [];
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    const jobNo = s(a[1]).toUpperCase();
    const mode = modeOf(jobNo);
    if (!mode || !/^\d+$/.test(s(a[0]))) continue;
    const b = rows[i + 1] ?? [];
    const r = blank(jobNo, mode);
    r.jobDate = parseThaiDmy(b[1]).date;
    r.shipper = s(a[2]);
    r.consignee = s(b[2]);
    r.agent = s(a[3]);
    r.houseNo = s(a[4]);
    r.masterNo = s(b[4]);
    r.voyage = s(a[5]);
    // รหัสสายการบิน 2 ตัวต้องมีตัวอักษร (TG, 5J, 8K) — "0615/26JUL" ไม่มีรหัสสายการบิน
    r.carrier = r.voyage.match(/^(?:[A-Z]{2}|[A-Z]\d|\d[A-Z])/i)?.[0].toUpperCase() ?? "";
    r.destination = s(a[6]);
    r.origin = mode === "AE" ? "BKK" : "";
    r.etd = flightDate(r.voyage, r.jobDate);
    // คอลัมน์ TIME = เวลาออกเที่ยวบิน (งานขาเข้าเป็น 00:00)
    r.etdTime = parseThaiDmy(`01/01/2000 ${s(b[5])}`).time;
    const eta = parseThaiDmy(b[6]);
    r.eta = eta.date;
    r.etaTime = eta.time;
    r.packages = n(a[7]);
    r.grossKg = n(a[8]);
    r.chargeKg = n(a[9]);
    r.chargeByVolume = s(b[9]).toUpperCase().startsWith("V");
    r.cs = s(a[10]);
    r.sale = s(b[10]);
    r.remark = s(a[12]);
    r.customer = mode === "AI" ? r.consignee : r.shipper;
    out.push(r);
    i++;
  }
  return out;
}

/** รายงาน OCEAN: แถวบน [NO, ETD, CARRIER, AGENT, BOOKING, JOB NO, HBL, LINER BKG, LOCAL CUST, CUST I/V, FEEDER, POL, DISCH ETA, DEST ETA, LOADING, 20', 20'RF, 40', 40'HQ, 40'RF, LCL, TRANSPORT, SHIPPING, CS, COMMODITY, REMARK]
 *                แถวล่าง [ , ETA, COLOAD, AGENT REF, BOOKING DATE, JOB DATE, POD DATE, M-B/L, OVERSEA CUST, CUST P/O, VESSEL, , DISCH PORT, DEST PORT, ..., SALE] */
export function parseOceanReport(rows: Row[]): FreightRecord[] {
  const out: FreightRecord[] = [];
  // รายงานจัดกลุ่มตามสายเรือ: "CARRIER :  HAPAG LLOYD - HAPAG LLOYD" แล้วตามด้วยงาน และแถว "Total :"
  let groupCarrier = "";
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    const c0 = s(a[0]);
    if (/^CARRIER\s*:/i.test(c0)) {
      groupCarrier = c0.replace(/^CARRIER\s*:\s*/i, "").split(" - ")[0].trim();
      continue;
    }
    const jobNo = s(a[5]).toUpperCase();
    const mode = modeOf(jobNo);
    if (!mode || !/^\d+$/.test(s(a[0]))) continue;
    const b = rows[i + 1] ?? [];
    const r = blank(jobNo, mode);
    r.bookingDate = parseThaiDmy(b[4]).date;
    r.jobDate = parseThaiDmy(b[5]).date || r.bookingDate;
    r.loadingDate = parseThaiDmy(a[14]).date;
    r.etd = parseThaiDmy(a[1]).date;
    // ETA: แถวล่าง ETA → DISCHARGE ETA → DESTINATION ETA
    r.eta = parseThaiDmy(b[1]).date || parseThaiDmy(a[12]).date || parseThaiDmy(a[13]).date;
    r.carrier = s(a[2]) || groupCarrier;
    r.coload = s(b[2]);
    r.agent = s(a[3]);
    r.agentRef = s(b[3]);
    r.bookingNo = s(a[4]);
    r.houseNo = s(a[6]);
    r.linerBooking = s(a[7]);
    r.masterNo = s(b[7]);
    r.shipper = s(a[8]);
    r.consignee = s(b[8]);
    r.invoiceNo = s(a[9]);
    r.poNo = s(b[9]);
    r.feeder = s(a[10]);
    r.voyage = s(b[10]) || r.feeder;
    r.origin = s(a[11]);
    r.dischargePort = s(b[12]);
    r.destination = s(b[13]) || r.dischargePort;
    r.svcTransport = s(a[21]).toUpperCase() === "Y";
    r.svcShipping = s(a[22]).toUpperCase() === "Y";
    r.c20 = n(a[15]);
    r.c20rf = n(a[16]);
    r.c40 = n(a[17]);
    r.c40hq = n(a[18]);
    r.c40rf = n(a[19]);
    r.lclCbm = n(a[20]);
    r.cs = s(a[23]);
    r.sale = s(b[23]);
    r.commodity = s(a[24]);
    r.remark = s(a[25]);
    r.customer = mode === "SI" ? r.consignee : r.shipper;
    out.push(r);
    i++;
  }
  return out;
}

export function parseBookingRows(rows: Row[]): { kind: "air" | "ocean" | null; records: FreightRecord[] } {
  const kind = detectReportKind(rows);
  if (kind === "air") return { kind, records: parseAirReport(rows) };
  if (kind === "ocean") return { kind, records: parseOceanReport(rows) };
  return { kind: null, records: [] };
}

/** JOB SUBMITTED SUMMARY (ข้อความจาก PDF) → jobNo → { status, customer } */
export interface JobSummaryRow {
  status: string;
  customer: string;
  openDate: string;
  daysOpen: number;
}

export function parseJobSummaryText(text: string): Map<string, JobSummaryRow> {
  const map = new Map<string, JobSummaryRow>();
  const re = /^\s*\d+\s+([AS][IE]\d{8})\s+(Job\s+\w+)?\s*[\d,.]+\s+(.+?)\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d+)\s*$/;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(re);
    if (m)
      map.set(m[1], {
        status: (m[2] ?? "").replace(/\s+/g, " "),
        customer: m[3].replace(/\s+/g, " ").trim(),
        openDate: `${m[6]}-${m[5]}-${m[4]}`,
        daysOpen: Number(m[7]),
      });
  }
  return map;
}

/** รวมข้อมูลใหม่เข้ากับชุดเดิม — แทนที่ตามโหมดที่อัปโหลด, คงสถานะเดิมถ้าไฟล์ใหม่ไม่มี */
export function mergeFreight(existing: FreightRecord[], incoming: FreightRecord[]): FreightRecord[] {
  const dedupedIncoming = Array.from(new Map(incoming.map((r) => [r.jobNo, r])).values());
  const prev = new Map(existing.map((r) => [r.jobNo, r]));
  const modes = new Set(dedupedIncoming.map((r) => r.mode));
  const kept = existing.filter((r) => !modes.has(r.mode));
  const merged = dedupedIncoming.map((r) => {
    const old = prev.get(r.jobNo);
    if (!old) return r;
    return {
      ...r,
      status: r.status || old.status,
      customer: old.customer || r.customer,
      openDate: r.openDate || old.openDate || "",
      daysOpen: r.daysOpen || old.daysOpen || 0,
    };
  });
  return [...kept, ...merged];
}

/**
 * นำสถานะจาก JOB SUBMITTED SUMMARY เข้างาน Freight ที่มีอยู่ (จับคู่ด้วยเลขงาน)
 * สถานะว่างใน PDF ไม่ทับค่าเดิม · งานที่ไม่มีในชุดเดิมไม่เพิ่ม (ข้อมูลงานหลักมาจากรายงาน Booking)
 */
export function applyJobSummary(
  records: FreightRecord[],
  summary: Map<string, JobSummaryRow>,
): { records: FreightRecord[]; matched: number; changed: number; unknown: number } {
  let matched = 0;
  let changed = 0;
  const next = records.map((r) => {
    const s = summary.get(r.jobNo);
    if (!s) return r;
    matched++;
    const status = s.status || r.status;
    if (status !== r.status) changed++;
    return {
      ...r,
      status,
      customer: s.customer || r.customer,
      openDate: s.openDate || r.openDate || "",
      daysOpen: s.daysOpen || r.daysOpen || 0,
    };
  });
  return { records: next, matched, changed, unknown: summary.size - matched };
}

/** id ของแถวที่แปลงจากงาน Freight (ใช้แยกออกจากงานในทะเบียนชิปเมนต์) — ค่าจริงอยู่ที่ @/domain/freight */
export { FREIGHT_ROW_PREFIX };

/**
 * แปลงงาน AIR/OCEAN Freight เป็นรูปแบบ JobRecord (service = "Freight") สำหรับหน้าภาพรวม
 * สถานะ: Job Complete → Completed, Job Control → In Progress (Control), ไม่ระบุ → Booking
 */
export function freightToJobRecord(r: FreightRecord): JobRecord {
  const st = r.status.toLowerCase();
  const status: JobRecord["status"] = st.includes("complete")
    ? "Completed"
    : st.includes("cancel")
      ? "Cancelled"
      : st.includes("control") || st.includes("wait")
        ? "In Progress"
        : "Booking";
  const exp = r.mode === "SE" || r.mode === "AE";
  const primary = exp ? r.etd || r.eta : r.eta || r.etd;
  const month = (primary || r.jobDate || "").slice(0, 7) || null;
  return {
    id: `${FREIGHT_ROW_PREFIX}${r.jobNo}`,
    jobNo: r.jobNo,
    service: "Freight",
    serviceLabel: `Freight · ${FREIGHT_MODE_META[r.mode].label}`,
    status,
    statusDetail: r.status || "Job Booking",
    statusRaw: r.status,
    customer: r.customer,
    consignee: r.consignee,
    bl: r.houseNo,
    etd: r.etd || null,
    eta: r.eta || null,
    jobDate: r.jobDate || null,
    draftCustoms: false,
    advanceDoc: false,
    doReleased: false,
    customsFiled: false,
    cleared: false,
    draftDate: null,
    customsDate: null,
    doDate: null,
    clearDate: null,
    advanceDate: null,
    sourceSheet: "freight",
    sourceRow: 0,
    nextAction: null,
    month,
    year: month ? Number(month.slice(0, 4)) : null,
    ageDays: r.daysOpen || null,
    flags: [],
    mbl: r.masterNo,
    hbl: r.houseNo,
  };
}

/**
 * รวมงานสำหรับหน้าภาพรวม: งาน Freight (SI/SE/AI/AE) ใช้ข้อมูลจากแท็บ AIR/OCEAN FREIGHT
 * แถวชิปเมนต์ที่เลขงานซ้ำกับงาน Freight จะถูกตัดออกเพื่อไม่นับซ้ำ (แถว Transport คงไว้)
 */
export function mergeFreightIntoJobs(jobs: JobRecord[], freight: FreightRecord[]): JobRecord[] {
  const ids = new Set(freight.map((r) => r.jobNo.toUpperCase()));
  const kept = withoutFreightJobs(jobs).filter((j) => j.service === "Transport" || !ids.has(String(j.jobNo || "").trim().toUpperCase()));
  return [...kept, ...freight.map(freightToJobRecord)];
}

/** เลขงาน Freight: SI/SE/AI/AE + ตัวเลข 8 หลัก (งานชิปปิ้งขึ้นต้นด้วย SH เช่น SHSI, SHAE) */
export function isFreightJobNo(jobNo: string | null | undefined): boolean {
  return /^(SI|SE|AI|AE)\d{8}$/i.test(String(jobNo || "").trim());
}

/** ตัดงาน Freight ออกจากทะเบียนชิปเมนต์ (แถว Transport ของงาน Freight คงไว้ เพราะเป็นเที่ยวรถ) */
export function withoutFreightJobs(jobs: JobRecord[]): JobRecord[] {
  return jobs.filter((j) => j.service === "Transport" || !isFreightJobNo(j.jobNo));
}

export function teuOf(r: FreightRecord): number {
  return r.c20 + r.c20rf + 2 * (r.c40 + r.c40hq + r.c40rf);
}

/** ตรวจจุดผิดปกติของข้อมูลต้นทาง (ไม่แก้ข้อมูล แค่แจ้งเตือน) */
export function freightWarnings(r: FreightRecord): string[] {
  const w: string[] = [];
  const air = FREIGHT_MODE_META[r.mode].transport === "air";
  if (r.eta && r.etd && r.eta < r.etd) w.push("ETA ก่อน ETD");
  else if (r.eta && r.jobDate && r.eta < r.jobDate) w.push("ETA ก่อนวันเปิดงาน");
  if (!r.eta) w.push("ไม่มี ETA");
  // Ocean: OPEN DATE ในสรุปงาน = BOOKING DATE (ปกติ) — แจ้งเฉพาะเมื่อไม่ตรงทั้งวันจองและวันเปิดงาน
  if (r.openDate && r.jobDate && r.openDate !== r.jobDate && r.openDate !== r.bookingDate)
    w.push(`วันเปิดงานในสรุปงาน (${r.openDate}) ไม่ตรงกับรายงาน Booking`);
  if (!r.houseNo) w.push(air ? "ไม่มี HAWB" : "ไม่มี HBL");
  if (!r.masterNo || /^TBA$/i.test(r.masterNo)) w.push(air ? "ไม่มี MAWB" : "ไม่มี M-B/L");
  if (!r.voyage) w.push(air ? "ไม่มีเที่ยวบิน" : "ไม่มีชื่อเรือ");
  if (/unused/i.test(`${r.shipper} ${r.consignee}`)) w.push("ชื่อในรายงานเป็นค่าทดสอบ (unused)");
  if (!r.shipper) w.push("ไม่มีชื่อ Shipper");
  if (!r.consignee) w.push("ไม่มีชื่อ Consignee");
  if (!r.status) w.push("ไม่มีสถานะในสรุปงาน");
  return w;
}
