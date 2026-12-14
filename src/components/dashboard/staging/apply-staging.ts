/**
 * นำแถว Staging ที่ผู้ใช้เลือกไปรวมกับรายการงานปัจจุบัน
 * - แถวที่ชี้งานเดิมได้ → buildUpdatedJob (เฉพาะแถวที่มีการเปลี่ยนแปลง)
 * - แถวใหม่ (ไม่ใช่งานว่าง) → buildNewJob และกันเพิ่มซ้ำในรอบเดียวกัน
 * - แถวที่เลขซ้ำระบุไม่ได้ (ambiguous) → ข้าม
 */
import type { JobRecord } from "@/types/dashboard";
import { buildJobIndex, resolveByKeys } from "@/domain/jobs/job-match";
import { buildNewJob, buildUpdatedJob } from "@/domain/jobs/job-merge";
import type { StagingRecord, StagingTransportRecord } from "./types";

export function computeChangedJobs(
  recordsToApply: StagingRecord[],
  currentJobs: JobRecord[]
) {
  const updatedJobsList = [...currentJobs];
  const changedJobs: JobRecord[] = [];
  let applyNew = 0;
  let dateUpdatedCount = 0;

  const idxById = new Map<string, number>();
  updatedJobsList.forEach((j, idx) => {
    if (j.id) idxById.set(String(j.id), idx);
  });
  const currentIndex = buildJobIndex(currentJobs);
  // งานใหม่ที่เพิ่มในรอบนี้ (กันเพิ่มซ้ำ)
  const addedIndexMap = new Map<string, number>();

  for (const stg of recordsToApply) {
    if (stg.isAmbiguous) continue;
    const stgKey = stg.jobNo.trim().toUpperCase();
    const stgJoin = (stg.joinNo || "")
      .trim()
      .toUpperCase()
      .replace(/\s*\((SEA|AIR)\)\s*$/i, "")
      .trim();

    let existingIdx = stg.targetId ? idxById.get(String(stg.targetId)) : undefined;
    if (existingIdx === undefined) {
      existingIdx =
        addedIndexMap.get(stgKey) ?? (stgJoin ? addedIndexMap.get(stgJoin) : undefined);
    }
    if (existingIdx === undefined) {
      const matched = resolveByKeys(currentIndex, stgKey, stgJoin, stg);
      if (matched.ambiguous) continue;
      if (matched.job) existingIdx = idxById.get(String(matched.job.id));
    }

    if (existingIdx !== undefined) {
      if (
        stg.isDateChanged ||
        stg.isCustomsChanged ||
        stg.isStatusChanged ||
        stg.isChanged
      ) {
        const target = buildUpdatedJob(updatedJobsList[existingIdx], stg);
        updatedJobsList[existingIdx] = target;
        changedJobs.push(target);
        dateUpdatedCount++;
      }
      continue;
    }

    if (stg.isBlankDummy) continue;

    applyNew++;
    const newJobRecord = buildNewJob(stg, updatedJobsList.length);
    updatedJobsList.push(newJobRecord);
    changedJobs.push(newJobRecord);
    const newIdx = updatedJobsList.length - 1;
    addedIndexMap.set(stgKey, newIdx);
    if (stgJoin && !addedIndexMap.has(stgJoin)) addedIndexMap.set(stgJoin, newIdx);
  }

  return { updatedJobsList, changedJobs, applyNew, dateUpdatedCount };
}

/** เที่ยวรถที่ควรบันทึก: เที่ยวใหม่ หรือวันส่ง/คนขับ/ทะเบียนเปลี่ยน */
export function isActionableTrip(t: StagingTransportRecord): boolean {
  return Boolean(t.isNew || t.actionType === "new" || t.isDateChanged || t.isDriverChanged || t.isPlateChanged);
}

