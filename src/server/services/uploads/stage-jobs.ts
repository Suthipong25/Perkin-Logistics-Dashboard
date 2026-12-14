/**
 * จับคู่แถวงานจากไฟล์กับงานในระบบ แล้วจัดประเภท (อัปเดต / งานใหม่จริง / งานเก่า / เลขชั่วคราว / ระบุแถวไม่ได้)
 *
 * เป็น stateful เพราะหลายไฟล์อาจอ้างงานเดียวกันด้วยเลขต่างกัน (เลขงาน vs เลข Join)
 * จึงต้องจำว่าเลขไหนชี้ไปเลขหลักตัวไหน และรวมแถวที่ชี้งานเดียวกันเข้าด้วยกัน
 */
import type { JobRecord } from "@/types/dashboard";
import { stripModeSuffix } from "@/lib/excel-parser";
import { AMBIGUOUS_NOTE, TEMPORARY_JOB_NOTE, isTemporaryJob, resolveByKeys, type JobIndex } from "@/domain/jobs/job-match";
import { mergeStagingJobRows } from "@/domain/jobs/job-merge";

export type StagedJobRow = Record<string, any>;

/** งานที่วันปฏิบัติงานก่อนวันนี้ถือเป็นงานเก่า ไม่นำเข้าเป็นงานใหม่ */
const OLD_JOB_CUTOFF = "2026-01-01";
const PLACEHOLDER_CUSTOMERS = ["-", "—", "ลูกค้าใหม่"];

export function createJobStager(jobIndex: JobIndex, jobsById: Map<string, JobRecord>) {
  const staged = new Map<string, StagedJobRow>();
  const joinToPrimary = new Map<string, string>();

  /** คืน true ถ้าแถวนี้ต้องบันทึก (นับเป็น actionable); แถวไม่มีเลขใดเลย = ข้าม */
  function add(r: any, fileType: string): boolean {
    const rawKey = stripModeSuffix(String(r.jobNo || ""));
    const rawJoin = stripModeSuffix(String(r.joinNo || ""));
    if (!rawKey && !rawJoin) return false;

    // ใช้ผลจับคู่จาก parser ก่อน ถ้าไม่มีจึงจับคู่ด้วยเลขงาน
    const fromParser = r.targetId ? jobsById.get(String(r.targetId)) : undefined;
    const matched = fromParser
      ? { job: fromParser, ambiguous: false }
      : r.isAmbiguous
      ? { job: undefined, ambiguous: true }
      : resolveByKeys(jobIndex, rawKey, rawJoin, r);
    const existing = matched.job;
    const exists = Boolean(existing) || matched.ambiguous;

    const canonicalKey = existing
      ? stripModeSuffix(existing.jobNo)
      : (rawKey && joinToPrimary.get(rawKey)) || (rawJoin && joinToPrimary.get(rawJoin)) || rawKey || rawJoin;
    if (rawKey) joinToPrimary.set(rawKey, canonicalKey);
    if (rawJoin) joinToPrimary.set(rawJoin, canonicalKey);

    const isExport = /^(SH)?(SE|AE)/i.test(canonicalKey);
    const opDate = isExport
      ? String(r.etd || r.submitDate || r.eta || "")
      : String(r.eta || r.submitDate || r.etd || "");

    const isPastOrOld = !exists && Boolean(opDate && opDate < OLD_JOB_CUTOFF);
    const hasValidCustomer = Boolean(r.customer && !PLACEHOLDER_CUSTOMERS.includes(String(r.customer).trim()));
    const isTemporary = !exists && isTemporaryJob(r);
    const isBlankDummy =
      isTemporary ||
      (!exists && !hasValidCustomer && !r.containerType && !r.grossWeight && !r.bl && !r.commodity);
    const isGenuineNew = !exists && !isPastOrOld && !isBlankDummy;

    const actionable =
      isGenuineNew ||
      (exists &&
        !matched.ambiguous &&
        (Boolean(r.isDateChanged) || Boolean(r.isStatusChanged) || Boolean(r.isCustomsChanged) || Boolean(r.isChanged)));

    const row: StagedJobRow = {
      ...r,
      jobNo: canonicalKey,
      joinNo: rawJoin && rawJoin !== canonicalKey ? rawJoin : rawKey !== canonicalKey ? rawKey : r.joinNo || "",
      fileType,
      targetId: existing?.id,
      isAmbiguous: matched.ambiguous,
      ...(matched.ambiguous ? { validationNote: AMBIGUOUS_NOTE } : {}),
      ...(isTemporary ? { validationNote: TEMPORARY_JOB_NOTE } : {}),
      isPastOrOld,
      isBlankDummy,
      isGenuineNew,
    };

    const prev = staged.get(canonicalKey);
    staged.set(canonicalKey, prev ? mergeStagingJobRows(prev, row) : row);
    return actionable;
  }

  return {
    add,
    has: (key: string) => staged.has(key),
    rows: () => Array.from(staged.values()),
  };
}
