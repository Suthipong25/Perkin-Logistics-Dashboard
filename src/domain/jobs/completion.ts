/**
 * วันปิดงาน = วันที่งานเปลี่ยนเข้า Job Waiting หรือ Job Complete (ครั้งแรก)
 * 1) วันแรกที่ log ใน job_history บันทึกว่าเปลี่ยนจากสถานะก่อนหน้าเข้า Waiting / Completed
 *    log ที่ไม่มีสถานะก่อนหน้า = ระบบเพิ่งเห็นงานครั้งแรก (เช่น อัปโหลดไฟล์ทั้งปี) ไม่ใช่วันปิดงานจริง → ไม่ใช้
 * 2) ไม่มี log → ประมาณจากวันเคลียร์ (clearDate)
 * 3) ไม่มีวันเคลียร์ → ETD (ส่งออก) / ETA (นำเข้า) / วันเปิดงาน
 */
import type { JobRecord } from "@/types/dashboard";
import { FREIGHT_ROW_PREFIX } from "@/domain/freight";
import { classifyJob, type JobStage } from "@/domain/jobs/job-status";
import { jobDeadline } from "@/domain/jobs/job-dates";

export interface StageLogItem {
  key: string;
  stage: JobStage;
  date: string;
  /** สถานะก่อนหน้า — ว่าง = บันทึกครั้งแรกที่ระบบเห็นงาน */
  from?: string | null;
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

const CLOSED: readonly JobStage[] = ["Waiting", "Completed"];

/** key → วันแรกที่เปลี่ยนเข้า Waiting / Completed จริงตาม log (entries เรียงตามเวลาจาก API) */
export function buildCompletedLog(entries: StageLogItem[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const e of entries) {
    if (CLOSED.includes(e.stage) && e.from && !map.has(e.key)) map.set(e.key, e.date);
  }
  return map;
}

export function completedDateOf(job: JobRecord, log: Map<string, string>): CompletedInfo | null {
  if (!CLOSED.includes(classifyJob(job))) return null;
  const logged = log.get(String(job.id || ""));
  if (logged) return { date: logged, estimated: false };
  const est = iso(job.clearDate) || iso(jobDeadline(job).date);
  return est ? { date: est, estimated: true } : null;
}
