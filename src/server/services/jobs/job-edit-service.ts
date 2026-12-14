/**
 * Use cases ของรายละเอียดงาน: อ่านงาน และแก้ไขงานจากหน้าเว็บ
 *
 * ลำดับการแก้ไข: ตรวจข้อมูล → หาแถว → บันทึก DB (ต้องสำเร็จถ้าระบบบังคับใช้ DB)
 *               → แจ้ง n8n ให้เขียนกลับ Excel → อัปเดตสำเนาในเครื่อง
 */
import crypto from "crypto";
import type { JobRecord } from "@/types/dashboard";
import { isDbRequired, jobsRepository } from "@/server/repositories";
import { ServiceError } from "../service-error";
import { notifyExcelEdit } from "./excel-sync";

/** ฟิลด์ที่แก้ผ่านหน้าเว็บได้ (ไม่รวม status / statusDetail / statusRaw และไม่เปิดให้แก้ customer/consignee) */
const EDITABLE_STRING_FIELDS = [
  "bl",
  "mbl",
  "hbl",
  "invoiceNo",
  "declarationNo",
  "containerType",
  "etd",
  "eta",
  "jobDate",
  "draftDate",
  "customsDate",
  "doDate",
  "clearDate",
  "advanceDate",
  "updateStatus",
  "remark",
] as const;
const EDITABLE_BOOLEAN_FIELDS = ["draftCustoms", "advanceDoc", "doReleased", "customsFiled", "cleared"] as const;
const MAX_TEXT_LENGTH = 1000;

export type JobPatch = Record<string, string | boolean | null>;

/** เก็บเฉพาะฟิลด์ที่อนุญาต; ชนิดข้อมูลผิด = 400 */
export function sanitizeJobPatch(body: Record<string, unknown>): JobPatch {
  const patch: JobPatch = {};
  for (const k of EDITABLE_STRING_FIELDS) {
    const val = body[k];
    if (val === undefined) continue;
    if (val !== null && typeof val !== "string") throw new ServiceError(400, `ค่าของฟิลด์ ${k} ไม่ถูกต้อง`);
    patch[k] = val === null ? null : val.slice(0, MAX_TEXT_LENGTH);
  }
  for (const k of EDITABLE_BOOLEAN_FIELDS) {
    const val = body[k];
    if (val === undefined) continue;
    if (typeof val !== "boolean") throw new ServiceError(400, `ค่าของฟิลด์ ${k} ไม่ถูกต้อง`);
    patch[k] = val;
  }
  return patch;
}

/** เลขงานซ้ำได้ จึงต้องระบุด้วย id; ไม่ระบุ id ใช้ได้เฉพาะเมื่อมีแถวเดียว */
function pickTargetRow(candidates: JobRecord[], requestedId: string): JobRecord | undefined {
  if (requestedId) return candidates.find((j) => String(j.id) === requestedId);
  return candidates.length === 1 ? candidates[0] : undefined;
}

export async function getJob(jobNo: string, requestedId: string | null): Promise<JobRecord | null> {
  if (requestedId) {
    const rows = await jobsRepository.findRowsByNo(jobNo);
    return rows.find((j) => String(j.id) === requestedId) || null;
  }
  return jobsRepository.findFirstByNo(jobNo);
}

export async function editJob(jobNo: string, body: Record<string, unknown>) {
  const candidates = await jobsRepository.findRowsByNo(jobNo);
  if (candidates.length === 0) throw new ServiceError(404, "ไม่พบหมายเลขงานนี้");
  const currentJob = pickTargetRow(candidates, body.id ? String(body.id) : "");
  if (!currentJob) {
    throw new ServiceError(409, "ระบุงานที่จะแก้ไม่ได้ (เลขงานซ้ำหรือข้อมูลเปลี่ยนแล้ว) กรุณารีเฟรชหน้าแล้วลองใหม่");
  }
  const rowId = currentJob.id ? String(currentJob.id) : undefined;

  const patch = sanitizeJobPatch(body);

  // เลข version จัดการฝั่งเซิร์ฟเวอร์เท่านั้น (Last-Write-Wins)
  const currentVersion = currentJob.version || 1;
  const nextVersion = currentVersion + 1;
  const versionedPatch = { ...patch, version: nextVersion } as Partial<JobRecord>;

  // บันทึกลง PostgreSQL ก่อน — ถ้าบันทึกไม่ได้ต้องแจ้ง error ห้ามตอบว่าสำเร็จ
  const dbSynced = await jobsRepository.updateInDatabase(jobNo, versionedPatch, rowId);
  if (isDbRequired() && !dbSynced) {
    throw new ServiceError(500, "บันทึกลงฐานข้อมูลไม่สำเร็จ ข้อมูลยังไม่ถูกแก้ไข กรุณาลองใหม่");
  }

  const editId = crypto.randomUUID();
  const syncedViaN8n = await notifyExcelEdit({ editId, jobNo, job: currentJob, patch, expectedVersion: currentVersion });

  const mirrored = jobsRepository.updateInLocalMirror(jobNo, versionedPatch, rowId);
  const merged = { ...currentJob, ...patch, version: nextVersion };
  return {
    ok: true,
    editId,
    syncedToExcel: syncedViaN8n,
    syncedViaN8n,
    syncedToDb: dbSynced,
    job: dbSynced ? merged : mirrored || merged,
    version: nextVersion,
  };
}
