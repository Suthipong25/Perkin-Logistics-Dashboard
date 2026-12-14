/**
 * วันที่งานเข้าสถานะ Job Complete (ใช้กติกาเดียวกับกราฟสถานะรายวันในหน้าภาพรวม)
 * 1) วันแรกที่ log ใน job_history บันทึกว่าเป็น Completed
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
