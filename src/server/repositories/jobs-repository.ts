import type { JobRecord } from "@/types/dashboard";
import {
  fetchJobByNoFromPostgres,
  fetchJobRowsByNoFromPostgres,
  fetchJobsFromPostgres,
  updateJobInPostgres,
  upsertJobsToPostgres,
} from "@/lib/db";
import { getJobs, updateJobInMemory } from "@/lib/data-store";
import { syncJobsToLocalMirror } from "@/lib/upload-sync-helpers";
import { mirrorToLocalFile, preferDatabase, type ReadResult } from "./storage";

export const jobsRepository = {
  async list(): Promise<ReadResult<JobRecord[]>> {
    return preferDatabase(await fetchJobsFromPostgres(), getJobs);
  },

  /** ทุกแถวที่ใช้เลขงานนี้ (job_no ไม่ unique) */
  async findRowsByNo(jobNo: string): Promise<JobRecord[]> {
    const rows = await fetchJobRowsByNoFromPostgres(jobNo);
    return rows && rows.length > 0 ? rows : getJobs().filter((j) => j.jobNo === jobNo);
  },

  /** แถวแรกของเลขงานนี้ */
  async findFirstByNo(jobNo: string): Promise<JobRecord | null> {
    return (await fetchJobByNoFromPostgres(jobNo)) || getJobs().find((j) => j.jobNo === jobNo) || null;
  },

  /** true = บันทึกลง DB สำเร็จ (ไม่มี DB หรือเชื่อมต่อไม่ได้ = false) */
  async updateInDatabase(jobNo: string, patch: Partial<JobRecord>, rowId?: string): Promise<boolean> {
    return updateJobInPostgres(jobNo, patch, rowId).catch((err) => {
      console.error("[DB] update connection error:", err);
      return false;
    });
  },

  updateInLocalMirror(jobNo: string, patch: Partial<JobRecord>, rowId?: string): JobRecord | null {
    return updateJobInMemory(jobNo, patch, rowId);
  },

  upsert(jobs: JobRecord[]) {
    return upsertJobsToPostgres(jobs);
  },

  mirrorToFile(jobs: JobRecord[], options?: { fullReplace?: boolean; createSnapshot?: boolean }): Promise<void> {
    return mirrorToLocalFile("jobs", () => syncJobsToLocalMirror(jobs, options));
  },
};
