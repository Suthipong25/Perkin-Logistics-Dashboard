/**
 * Log สถานะงาน (Booking → Control → Waiting → Complete) ลงตาราง public.job_history
 * - field_name = "stage", job_no = รหัสแถวงาน (JobRecord.id / freight:<jobNo>)
 * - บันทึกเมื่อสถานะเปลี่ยน หรือเมื่อพบงานใหม่ครั้งแรก
 * กราฟสถานะรายวันนับจาก log นี้ (งานเดียวขึ้นได้หลายกราฟตามวันที่เข้าแต่ละสถานะ)
 */
import type { Pool, PoolClient } from "pg";
import { JobRecord } from "@/types/dashboard";
import { classifyJob, JobStage } from "@/lib/dashboard-helpers";

export const STAGE_FIELD = "stage";

export interface StageChange {
  key: string;
  prev: JobStage | null;
  next: JobStage;
  source: string;
}

export interface StageLogEntry {
  key: string;
  stage: JobStage;
  /** วันที่ (เวลาไทย) YYYY-MM-DD */
  date: string;
}

export function stageOf(status?: string | null, statusDetail?: string | null, statusRaw?: string | null): JobStage {
  return classifyJob({
    status: status || "",
    statusDetail: statusDetail || "",
    statusRaw: statusRaw || "",
  } as JobRecord);
}

/** เทียบสถานะเดิม (จากฐานข้อมูล) กับสถานะใหม่ คืนเฉพาะรายการที่เปลี่ยนหรือเป็นงานใหม่ */
export function diffStages(
  before: Map<string, JobStage>,
  after: Array<{ key: string; stage: JobStage }>,
  source: string
): StageChange[] {
  const out: StageChange[] = [];
  for (const { key, stage } of after) {
    const prev = before.get(key) ?? null;
    if (prev !== stage) out.push({ key, prev, next: stage, source });
  }
  return out;
}

export async function insertStageChanges(db: Pool | PoolClient, changes: StageChange[]): Promise<void> {
  const CHUNK = 300;
  for (let i = 0; i < changes.length; i += CHUNK) {
    const chunk = changes.slice(i, i + CHUNK);
    const values: unknown[] = [];
    const rows = chunk.map((c, k) => {
      const b = k * 5;
      values.push(c.key, STAGE_FIELD, c.prev, c.next, c.source);
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, CURRENT_TIMESTAMP)`;
    });
    await db.query(
      `INSERT INTO public.job_history (job_no, field_name, old_value, new_value, source_file, changed_at)
       VALUES ${rows.join(",")}`,
      values
    );
  }
}

/** สถานะปัจจุบันของงานในตาราง public.jobs ตามรหัสแถว */
export async function fetchJobStages(db: Pool | PoolClient, ids: string[]): Promise<Map<string, JobStage>> {
  const map = new Map<string, JobStage>();
  if (ids.length === 0) return map;
  const res = await db.query(
    `SELECT id, status, status_detail, status_raw FROM public.jobs WHERE id = ANY($1::text[])`,
    [ids]
  );
  for (const r of res.rows) map.set(String(r.id), stageOf(r.status, r.status_detail, r.status_raw));
  return map;
}

export async function fetchStageLog(db: Pool): Promise<StageLogEntry[]> {
  const res = await db.query(
    `SELECT job_no, new_value,
            to_char(changed_at AT TIME ZONE 'Asia/Bangkok', 'YYYY-MM-DD') AS d
       FROM public.job_history
      WHERE field_name = $1
      ORDER BY changed_at`,
    [STAGE_FIELD]
  );
  return res.rows.map((r) => ({ key: String(r.job_no), stage: r.new_value as JobStage, date: String(r.d) }));
}
