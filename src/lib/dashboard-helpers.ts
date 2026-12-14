/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — SHARED HELPERS & UTILITIES
 * ============================================================================
 * ไฟล์นี้รวบรวมฟังก์ชันสำหรับ "แสดงผล" (format ตัวเลข/วันที่, สี badge, ป้ายสถานะ)
 * กฎธุรกิจ (สถานะงาน, กำหนดส่ง, สถานะเที่ยวรถ) อยู่ที่ src/domain
 * เช่น การแปลงวันที่, การจัดกลุ่มบริการ, การคำนวณสถานะงาน, และการจัดฟอร์แมตตัวเลข
 * 
 * วัตถุประสงค์เพื่อลดการเขียนโค้ดซ้ำซ้อน (DRY Principle) และทำให้ระบบบำรุงรักษาง่าย
 * 
 * สารบัญฟังก์ชัน:
 * 1. SERVICES & MONTHS: ค่าคงที่บริการหลัก 5 หมวด และรายชื่อเดือนภาษาไทย
 * 2. MONTH_FILTER_OPTIONS: ตัวเลือกสำหรับ Dropdown กรองข้อมูลรายเดือน
 * 3. fmtNum / fmtDate / fmtMonth: จัดรูปแบบตัวเลขและวันที่ (พ.ศ. / ค.ศ.)
 * 4. getJobMonth: ดึงเดือน (YYYY-MM) จาก Job Record อย่างแม่นยำ
 * 5. daysOpen / isOpen: คำนวณจำนวนวันที่เปิดงานและตรวจสอบว่ายังไม่ปิดงานหรือไม่
 * 6. serviceMeta / statusMeta: ดึงสี Badge, รหัสย่อ และ Label ของสถานะงาน
 * 7. computeNextAction: คำนวณขั้นตอนถัดไปในกระบวนการศุลกากร 5 ขั้นตอน
 * 8. classifyContainer: จัดกลุ่มขนาดตู้คอนเทนเนอร์ (40' HC, 40' DC, 20' DC, รถบรรทุก)
 * ============================================================================
 */


import { JobRecord, ServiceKey } from "@/types/dashboard";
import { isValidIso } from "@/domain/time";
import { classifyJob } from "@/domain/jobs/job-status";

/**
 * @deprecated กฎธุรกิจย้ายไป src/domain แล้ว — โค้ดใหม่ให้ import จาก @/domain/... โดยตรง
 * re-export ไว้เพื่อให้ component เดิมใช้ต่อได้ระหว่างทยอยย้าย
 */
export { isValidIso } from "@/domain/time";
export { classifyJob, isStageAdvance, isOpen, computeNextAction, withJoinBookingStatus, type JobStage } from "@/domain/jobs/job-status";
export { isExportJob, withJoinDeadlines, getJobMonth, jobDeadline, daysOpen } from "@/domain/jobs/job-dates";
export {
  tripMonth,
  tripDay,
  transportDeliveryDate,
  hasTransportInvoice,
  transportStatus,
  tripStage,
  type TransportStatus,
} from "@/domain/transport/trip-status";

/* ============================================================================
 * 1. SERVICES & METADATA CONFIGURATION
 * กำหนดรหัสบริการ สีธีมประจำบริการ และชื่อย่อตามระบบชิปเมนต์ของ Perkin Logistics
 * ============================================================================ */
export const SERVICES = [
  { key: "SEA Import", name: "Sea Import", code: "SEA-IMP", color: "#073766" },
  { key: "AIR Import", name: "Air Import", code: "AIR-IMP", color: "#0d7a5f" },
  { key: "SEA Export", name: "Sea Export", code: "SEA-EXP", color: "#f56a22" },
  { key: "AIR Export", name: "AIR Export", code: "AIR-EXP", color: "#5288b6" },
  { key: "Transport", name: "Transport", code: "TRN", color: "#d97706" },
  { key: "Freight", name: "Freight", code: "FRT", color: "#c07d53" },
] as const;

/* รายชื่อเดือนย่อภาษาไทยสำหรับแสดงผลบน Dashboard */
export const MONTHS = [
  "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
  "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.",
];

/* ตัวเลือกสำหรับ Dropdown หรือ Segmented Button ในการกรองตามเดือน (เรียง ม.ค. - ธ.ค. 26) */
export const MONTH_FILTER_OPTIONS = [
  { key: "all", label: "ทุกเดือน (All 12 Months)" },
  { key: "2026-01", label: "ม.ค. 26" },
  { key: "2026-02", label: "ก.พ. 26" },
  { key: "2026-03", label: "มี.ค. 26" },
  { key: "2026-04", label: "เม.ย. 26" },
  { key: "2026-05", label: "พ.ค. 26" },
  { key: "2026-06", label: "มิ.ย. 26" },
  { key: "2026-07", label: "ก.ค. 26" },
  { key: "2026-08", label: "ส.ค. 26" },
  { key: "2026-09", label: "ก.ย. 26" },
  { key: "2026-10", label: "ต.ค. 26" },
  { key: "2026-11", label: "พ.ย. 26" },
  { key: "2026-12", label: "ธ.ค. 26" },
];

/* ============================================================================
 * 2. FORMATTING HELPERS
 * ฟังก์ชันจัดฟอร์แมตตัวเลขและวันที่ให้อ่านง่าย
 * ============================================================================ */

/**
 * แปลงตัวเลขให้มีเครื่องหมายจุลภาค (Comma) คั่นหลักพัน เช่น 1,234
 */
export function fmtNum(n: number | null | undefined): string {
  return new Intl.NumberFormat("en-US").format(Number(n || 0));
}


/**
 * จัดรูปแบบวันที่ ISO YYYY-MM-DD เป็น "วันที่ เดือนย่อ ปี" เช่น "10 ต.ค. 2026"
 */
export function fmtDate(iso: string | null | undefined): string {
  if (!isValidIso(iso)) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * จัดรูปแบบเดือน ISO YYYY-MM เป็น "เดือนย่อ ปีสั้น" เช่น "ต.ค. 26"
 */
export function fmtMonth(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}$/.test(iso)) return "—";
  const [y, m] = iso.split("-").map(Number);
  if (m < 1 || m > 12) return "—";
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
}

/**
 * คำนวณร้อยละ (Percentage) พร้อมปัดทศนิยม 1 ตำแหน่ง
 */
export function pct(a: number, b: number): number {
  return b ? Math.round((a / b) * 1000) / 10 : 0;
}

/** เดือนปัจจุบัน (เวลาไทย) เป็น YYYY-MM — ถ้าอยู่นอกช่วงตัวเลือก ใช้เดือนสุดท้ายที่มีในตัวเลือก */
export function currentMonthKey(): string {
  const key = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
  const keys = MONTH_FILTER_OPTIONS.map((m) => m.key).filter((k) => k !== "all");
  return keys.includes(key) ? key : keys[keys.length - 1];
}

/* ============================================================================
 * 3. BUSINESS LOGIC & CLASSIFICATION HELPERS
 * ลอจิกการจัดกลุ่มข้อมูลชิปเมนต์และกระบวนการทำงาน
 * ============================================================================ */


/**
 * ดึงข้อมูล Metadata ของบริการ (ชื่อเต็ม, โค้ด, สีประจำบริการ)
 */
export function serviceMeta(service: string) {
  const norm = (service || "").toUpperCase();
  return (
    SERVICES.find((s) => s.key.toUpperCase() === norm) || {
      key: service as ServiceKey,
      name: service,
      code: "OTHER",
      color: "#526275",
    }
  );
}


/**
 * ดึงสถานะการทำงาน (Key, Label, จุดสี และ Class ของ Badge)
 */
export function statusMeta(job: JobRecord) {
  const stage = classifyJob(job);
  if (stage === "Completed")
    return {
      key: "Completed",
      label: "Job Complete",
      dot: "bg-[#0d7a5f]",
      badge: "bg-[#e6f5f0] text-[#0d7a5f] border-[#0d7a5f]/25",
    };
  if (stage === "Cancelled")
    return {
      key: "Cancelled",
      label: "Job Cancelled",
      dot: "bg-[#6e7e91]",
      badge: "bg-slate-100 text-[#526275] border-slate-300",
    };
  if (stage === "Booking")
    return {
      key: "Booking",
      label: "Job Booking Request",
      dot: "bg-[#8b5cf6]",
      badge: "bg-[#ede9fe] text-[#6d28d9] border-[#8b5cf6]/30",
    };
  if (stage === "Waiting")
    return {
      key: "Waiting",
      label: "Job Waiting",
      dot: "bg-[#f56a22]",
      badge: "bg-[#fff1e8] text-[#c2410c] border-[#f56a22]/30",
    };
  return {
    key: "Control",
    label: "Job Control",
    dot: "bg-[#0284c7]",
    badge: "bg-[#e0f2fe] text-[#0369a1] border-[#0284c7]/25",
  };
}


export type UpdateStatusColorKey = "blue" | "amber" | "rose" | "emerald" | "purple" | "slate";

export interface UpdateStatusColorMeta {
  key: UpdateStatusColorKey;
  label: string;
  swatch: string;
  swatchHex: string;
  cellClass: string;
  cellStyle: { backgroundColor: string; color: string; borderColor: string };
}

export const UPDATE_STATUS_COLORS: Record<UpdateStatusColorKey, UpdateStatusColorMeta> = {
  blue: {
    key: "blue",
    label: "ฟ้า (ทั่วไป)",
    swatch: "bg-[#0284c7]",
    swatchHex: "#0284c7",
    cellClass: "text-[#073766] bg-[#eaf4fc] border-[#073766]/15",
    cellStyle: { backgroundColor: "#eaf4fc", color: "#073766", borderColor: "#bdd8f1" },
  },
  amber: {
    key: "amber",
    label: "เหลืองส้ม (รอติดตาม)",
    swatch: "bg-[#f59e0b]",
    swatchHex: "#f59e0b",
    cellClass: "text-[#92400e] bg-[#fef3c7] border-[#f59e0b]/40",
    cellStyle: { backgroundColor: "#fef3c7", color: "#92400e", borderColor: "#fcd34d" },
  },
  rose: {
    key: "rose",
    label: "แดง (ด่วน/ติดปัญหา)",
    swatch: "bg-[#e11d48]",
    swatchHex: "#e11d48",
    cellClass: "text-[#9f1239] bg-[#ffe4e6] border-[#f43f5e]/40",
    cellStyle: { backgroundColor: "#ffe4e6", color: "#9f1239", borderColor: "#fda4af" },
  },
  emerald: {
    key: "emerald",
    label: "เขียว (เรียบร้อย)",
    swatch: "bg-[#10b981]",
    swatchHex: "#10b981",
    cellClass: "text-[#065f46] bg-[#d1fae5] border-[#10b981]/40",
    cellStyle: { backgroundColor: "#d1fae5", color: "#065f46", borderColor: "#6ee7b7" },
  },
  purple: {
    key: "purple",
    label: "ม่วง (บัญชี/วางบิล)",
    swatch: "bg-[#8b5cf6]",
    swatchHex: "#8b5cf6",
    cellClass: "text-[#5b21b6] bg-[#ede9fe] border-[#8b5cf6]/40",
    cellStyle: { backgroundColor: "#ede9fe", color: "#5b21b6", borderColor: "#c4b5fd" },
  },
  slate: {
    key: "slate",
    label: "เทา (หมายเหตุ)",
    swatch: "bg-[#64748b]",
    swatchHex: "#64748b",
    cellClass: "text-[#334155] bg-[#f1f5f9] border-[#94a3b8]/40",
    cellStyle: { backgroundColor: "#f1f5f9", color: "#334155", borderColor: "#cbd5e1" },
  },
};

/**
 * แยกสีไฮไลต์และข้อความออกจาก updateStatus (เช่น "[amber] รอใบเสร็จ" -> { color: "amber", text: "รอใบเสร็จ" })
 */
export function parseUpdateStatus(raw: string | undefined | null): {
  color: UpdateStatusColorKey;
  text: string;
  meta: UpdateStatusColorMeta;
} {
  const s = String(raw || "").trim();
  const m = s.match(/^\[(blue|amber|rose|emerald|purple|slate)\]\s*([\s\S]*)$/i);
  if (m) {
    const color = m[1].toLowerCase() as UpdateStatusColorKey;
    return {
      color,
      text: m[2].trim(),
      meta: UPDATE_STATUS_COLORS[color] || UPDATE_STATUS_COLORS.blue,
    };
  }
  return {
    color: "blue",
    text: s,
    meta: UPDATE_STATUS_COLORS.blue,
  };
}

/**
 * รวมรหัสสีไฮไลต์เข้ากับข้อความ updateStatus เพื่อบันทึกลงฐานข้อมูลโดยไม่ต้องแก้ Schema
 */
export function formatUpdateStatus(text: string, color: UpdateStatusColorKey = "blue"): string {
  const clean = parseUpdateStatus(text).text;
  if (!clean) return "";
  return color === "blue" ? clean : `[${color}] ${clean}`;
}

/**
 * จำแนกประเภทตู้คอนเทนเนอร์จากข้อความดิบใน Excel
 */
export function classifyContainer(raw: string | undefined): string {
  if (!raw) return "รถบรรทุก 4/6 ล้อ";
  const low = raw.toLowerCase();
  if (low.includes("40") && (low.includes("hq") || low.includes("hc"))) return "40' HQ/HC";
  if (low.includes("40")) return "40' DC";
  if (low.includes("20")) return "20' DC";
  return "รถบรรทุก 4/6 ล้อ";
}
