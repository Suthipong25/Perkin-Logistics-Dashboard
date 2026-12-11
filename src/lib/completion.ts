/**
 * วันที่งานเข้าสถานะ Job Complete (ใช้กติกาเดียวกับกราฟสถานะรายวันในหน้าภาพรวม)
 * 1) วันแรกที่ log ใน job_history บันทึกว่าเป็น Completed
 * 2) ไม่มี log → ประมาณจากวันเคลียร์ (clearDate)
 * 3) ไม่มีวันเคลียร์ → ETD (ส่งออก) / ETA (นำเข้า) / วันเปิดงาน
 */
import { JobRecord } from "@/types/dashboard";
import { classifyJob, jobDeadline, JobStage } from "@/lib/dashboard-helpers";
import { FREIGHT_ROW_PREFIX } from "@/lib/freight-parser";

export interface StageLogItem {
  key: string;
  stage: JobStage;
  date: string;
}

export interface CompletedInfo {
  /** YYYY-MM-DD */
  date: string;
  /** true = ไม่มี log ใช้วันที่ประมาณ */
  estimated: boolean;
}

const iso = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");

/** งาน Shipment (SEA/AIR) — ไม่รวม Transport และ Freight */
export const isShipmentJob = (j: JobRecord) =>
  j.service !== "Transport" && j.service !== "Freight" && !(j.id || "").startsWith(FREIGHT_ROW_PREFIX);

/** key → วันแรกที่เข้า Completed ตาม log (entries เรียงตามเวลาจาก API) */
export function buildCompletedLog(entries: StageLogItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const e of entries) {
    if (e.stage === "Completed" && !map.has(e.key)) map.set(e.key, e.date);
  }
  return map;
}

export function completedDateOf(job: JobRecord, log: Map<string, string>): CompletedInfo | null {
  if (classifyJob(job) !== "Completed") return null;
  const logged = log.get(String(job.id || ""));
  if (logged) return { date: logged, estimated: false };
  const est = iso(job.clearDate) || iso(jobDeadline(job).date);
  return est ? { date: est, estimated: true } : null;
}

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
export function todayBangkok(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

const TH_MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** "11 ธ.ค." */
export function fmtDayShort(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${TH_MONTH_SHORT[m - 1] || ""}`;
}

/** "ธันวาคม 2026" จาก YYYY-MM */
export function fmtMonthFull(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${TH_MONTH_FULL[m - 1] || ""} ${y}`;
}
