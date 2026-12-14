/**
 * Use cases ของหน้าอัปโหลด/ซิงก์ FWD
 *
 * - runJsonAction: smart_sync / apply / apply_transport (ผู้ใช้กดยืนยันจากหน้า staging)
 * - processUploadedFiles: อ่านไฟล์ → staging preview หรือบันทึกทันที (autoApply)
 *
 * ทุกฟังก์ชันคืน body ของ response สำเร็จ และ throw ServiceError เมื่อต้องตอบ error
 */
import type { JobRecord, TransportRecord } from "@/types/dashboard";
import type { dataAccess } from "@/lib/permissions";
import { buildNewJob, buildUpdatedJob } from "@/lib/upload-sync-helpers";
import { isDbRequired, jobsRepository, transportRepository } from "@/server/repositories";
import { ServiceError } from "../service-error";
import { stageUploadedFiles, type UploadedFile } from "./stage-files";
import type { StagedJobRow } from "./stage-jobs";
import type { StagedTrip } from "./stage-trip";

type Access = ReturnType<typeof dataAccess>;

const MAX_JSON_ITEMS = 10000;

const isValidJobItem = (v: unknown): v is JobRecord =>
  Boolean(v && typeof v === "object" && typeof (v as JobRecord).jobNo === "string" && (v as JobRecord).jobNo.trim() !== "");

function isValidTripItem(v: unknown): v is TransportRecord {
  if (!v || typeof v !== "object") return false;
  const t = v as TransportRecord;
  return Boolean((typeof t.tripNo === "string" && t.tripNo.trim()) || (typeof t.transportNo === "string" && t.transportNo.trim()));
}

const currentJobs = async () => (await jobsRepository.list()).data;
const currentTransport = async () => (await transportRepository.list()).data;

/** บันทึกลง DB — ล้มเหลวและระบบบังคับใช้ DB = หยุดทันที (ยังไม่เขียนสำเนาไฟล์) */
async function saveOrFail(
  save: Promise<{ success: boolean; error?: string }>,
  logLabel: string,
  userMessage: string
): Promise<boolean> {
  const res = await save;
  if (!res.success && isDbRequired()) {
    console.error(`[UPLOAD] ${logLabel} failed:`, res.error);
    throw new ServiceError(500, userMessage);
  }
  return res.success;
}

// ---------------------------------------------------------------------------
// JSON actions
// ---------------------------------------------------------------------------

async function smartSync(body: any, may: Access) {
  const rawJobs = Array.isArray(body.deltaJobs) ? body.deltaJobs : Array.isArray(body.jobs) ? body.jobs : [];
  const rawTrips = Array.isArray(body.trips) ? body.trips : [];
  if (rawJobs.length > MAX_JSON_ITEMS || rawTrips.length > MAX_JSON_ITEMS) {
    throw new ServiceError(413, "จำนวนรายการเกินขีดจำกัดต่อคำขอ");
  }
  const jobs = rawJobs.filter(isValidJobItem);
  const trips = rawTrips.filter(isValidTripItem);
  if (jobs.length !== rawJobs.length || trips.length !== rawTrips.length) {
    throw new ServiceError(400, "รูปแบบรายการงานหรือเที่ยวรถไม่ถูกต้อง");
  }
  if (trips.length > 0 && !may.transport) {
    throw new ServiceError(403, "ไม่มีสิทธิ์แก้ไขข้อมูลตารางเดินรถ");
  }

  let jobsSaved = true;
  if (jobs.length > 0) {
    jobsSaved = await saveOrFail(
      jobsRepository.upsert(jobs),
      "smart_sync jobs",
      "ไม่สามารถบันทึกงานลง PostgreSQL ได้ กรุณาลองใหม่"
    );
  }
  if (trips.length > 0) {
    await saveOrFail(
      transportRepository.upsert(trips),
      "smart_sync transport",
      "ไม่สามารถบันทึกเที่ยวรถลง PostgreSQL ได้ กรุณาลองใหม่"
    );
  }

  if (jobs.length > 0) await jobsRepository.mirrorToFile(jobs);
  if (trips.length > 0) await transportRepository.mirrorToFile(trips);

  const freshJobs = jobsSaved ? await currentJobs() : null;
  const freshTransport = may.transport ? await currentTransport() : [];
  return {
    ok: true,
    saved: true,
    smartSync: true,
    jobsUpdated: jobs.length,
    transportUpdated: trips.length,
    totalJobs: freshJobs ? freshJobs.length : undefined,
    ...(may.transport ? { totalTransport: freshTransport.length, transport: freshTransport } : {}),
    jobs: freshJobs,
    message: `ซิงก์และบันทึกข้อมูลเรียบร้อย! อัปเดตงาน ${jobs.length} รายการ และเที่ยวรถ ${trips.length} รายการลง Supabase PostgreSQL แล้ว`,
  };
}

async function applyJobs(body: any) {
  const rawDelta = Array.isArray(body.deltaJobs) ? body.deltaJobs : null;
  const rawFull = Array.isArray(body.jobs) ? body.jobs : null;
  const rawList = rawDelta ?? rawFull ?? [];
  if (rawList.length > MAX_JSON_ITEMS) throw new ServiceError(413, "จำนวนรายการเกินขีดจำกัดต่อคำขอ");
  const jobs = rawList.filter(isValidJobItem);
  if (jobs.length !== rawList.length) throw new ServiceError(400, "รูปแบบรายการงานไม่ถูกต้อง");

  await saveOrFail(jobsRepository.upsert(jobs), "apply jobs", "ไม่สามารถบันทึกลงฐานข้อมูล PostgreSQL ได้ กรุณาลองใหม่");
  // ส่งมาทั้งชุด (ไม่ใช่ delta) = แทนที่ไฟล์สำเนาทั้งไฟล์
  await jobsRepository.mirrorToFile(jobs, { fullReplace: Boolean(rawFull && !rawDelta), createSnapshot: true });

  const freshJobs = await currentJobs();
  return {
    ok: true,
    saved: true,
    totalJobs: freshJobs.length,
    upsertedJobs: jobs.length,
    jobs: freshJobs,
    message: `บันทึกข้อมูล ${jobs.length} รายการลงระบบและ PostgreSQL เรียบร้อยแล้ว`,
  };
}

async function applyTransport(body: any, may: Access) {
  if (!may.transport) throw new ServiceError(403, "ไม่มีสิทธิ์แก้ไขข้อมูลตารางเดินรถ");
  if (body.trips.length > MAX_JSON_ITEMS) throw new ServiceError(413, "จำนวนรายการเกินขีดจำกัดต่อคำขอ");
  const trips: TransportRecord[] = body.trips.filter(isValidTripItem);
  if (trips.length !== body.trips.length) throw new ServiceError(400, "รูปแบบรายการเที่ยวรถไม่ถูกต้อง");

  await saveOrFail(transportRepository.upsert(trips), "apply_transport", "ไม่สามารถบันทึกเที่ยวรถลง PostgreSQL ได้ กรุณาลองใหม่");
  await transportRepository.mirrorToFile(trips, { createSnapshot: true });

  const jobs = await currentJobs();
  const transport = await currentTransport();
  const isAdded = (t: TransportRecord) => {
    const x = t as TransportRecord & { isNew?: boolean; actionType?: string };
    return Boolean(x.isNew) || x.actionType === "new";
  };
  return {
    ok: true,
    saved: true,
    totalTransport: transport.length,
    addedTrips: trips.filter(isAdded).length,
    updatedTrips: trips.filter((t) => !isAdded(t)).length,
    transport,
    jobs,
    message: `นำเข้าเที่ยวรถสำเร็จ ${trips.length} รายการ ลงระบบและ PostgreSQL เรียบร้อยแล้ว`,
  };
}

export async function runJsonAction(body: any, may: Access) {
  if (body.action === "smart_sync") return smartSync(body, may);
  if (body.action === "apply" && (Array.isArray(body.deltaJobs) || Array.isArray(body.jobs))) return applyJobs(body);
  if (body.action === "apply_transport" && Array.isArray(body.trips)) return applyTransport(body, may);
  throw new ServiceError(400, "ไม่รองรับ action นี้ใน JSON payload");
}

// ---------------------------------------------------------------------------
// File upload
// ---------------------------------------------------------------------------

/** เลือกเฉพาะแถวที่ต้องบันทึกจริง: งานที่เปลี่ยน (ไม่รวมแถวที่ระบุไม่ได้) + งานใหม่จริง + เที่ยวที่ใหม่/เปลี่ยน */
export function planAutoApply(jobRows: StagedJobRow[], trips: StagedTrip[], existingJobs: JobRecord[]) {
  const jobsById = new Map(existingJobs.map((j) => [String(j.id), j] as const));
  const jobs: JobRecord[] = [];
  for (const stg of jobRows) {
    if (stg.isAmbiguous) continue;
    if (stg.actionType === "update" && (stg.isDateChanged || stg.isStatusChanged || stg.isCustomsChanged || stg.isChanged)) {
      const existing = jobsById.get(String(stg.targetId));
      if (existing) jobs.push(buildUpdatedJob(existing, stg));
    } else if (stg.isGenuineNew && stg.actionType === "new") {
      jobs.push(buildNewJob(stg, existingJobs.length));
    }
  }
  const tripsToApply = trips.filter((t) => t.isNew || t.isDateChanged || t.isDriverChanged || t.isPlateChanged);
  return { jobs, trips: tripsToApply as TransportRecord[] };
}

export async function processUploadedFiles(files: UploadedFile[], opts: { autoApply: boolean; may: Access }) {
  if (files.length === 0) throw new ServiceError(400, "ไม่พบไฟล์ที่อัปโหลด");
  const { may } = opts;

  const existingJobs = await currentJobs();
  const existingTransport = await currentTransport();
  const staging = await stageUploadedFiles(files, existingJobs, existingTransport, may.transport);
  const { fileResults, failedFiles, jobRows, trips, missingTrips } = staging;
  const failedPart = failedFiles.length > 0 ? { failedFiles } : {};
  const missingPart = trips.length > 0 ? { missingTrips } : {};
  const failedNote = failedFiles.length > 0 ? ` • อ่านไม่ได้ ${failedFiles.length} ไฟล์` : "";

  if (!opts.autoApply) {
    const hasTransport = trips.length > 0;
    const hasJobs = jobRows.length > 0;
    return {
      ok: true,
      multiple: files.length > 1,
      filesCount: files.length,
      files: fileResults,
      ...failedPart,
      hasTransport,
      hasJobs,
      isTransport: hasTransport && !hasJobs,
      totalRows: jobRows.length,
      rows: jobRows,
      transportTrips: trips,
      ...missingPart,
      message: `อ่านข้อมูลสำเร็จ ${fileResults.length} ไฟล์ (${jobRows.length} งาน • ${trips.length} เที่ยวรถ)` + failedNote,
    };
  }

  const plan = planAutoApply(jobRows, trips, existingJobs);
  await saveOrFail(jobsRepository.upsert(plan.jobs), "autoApply jobs", "ซิงก์อัตโนมัติไม่สำเร็จ บันทึกงานไม่ได้ กรุณาลองใหม่");
  const savedNote = plan.jobs.length > 0 ? " (ส่วนงานบันทึกแล้ว)" : "";
  await saveOrFail(
    transportRepository.upsert(plan.trips),
    "autoApply transport",
    `ซิงก์อัตโนมัติไม่สำเร็จ บันทึกเที่ยวรถไม่ได้${savedNote} กรุณาลองใหม่`
  );

  if (plan.jobs.length > 0) await jobsRepository.mirrorToFile(plan.jobs);
  if (plan.trips.length > 0) await transportRepository.mirrorToFile(plan.trips);

  const freshJobs = await currentJobs();
  const freshTransport = may.transport ? await currentTransport() : [];
  const ambiguousCount = jobRows.filter((r) => r.isAmbiguous).length;
  return {
    ok: true,
    autoApplied: true,
    filesCount: files.length,
    files: fileResults,
    ...failedPart,
    jobsUpdated: plan.jobs.length,
    transportUpdated: plan.trips.length,
    totalJobs: freshJobs.length,
    ...(may.transport ? { totalTransport: freshTransport.length, transport: freshTransport } : {}),
    jobs: freshJobs,
    ...missingPart,
    message:
      `⚡ ซิงก์อัตโนมัติสำเร็จ ${fileResults.length} ไฟล์! อัปเดตงาน ${plan.jobs.length} รายการ และเที่ยวรถ ${plan.trips.length} เที่ยวลง Supabase ทันที` +
      (ambiguousCount > 0 ? ` • ข้าม ${ambiguousCount} งานที่เลขซ้ำและระบุแถวไม่ได้` : "") +
      failedNote,
  };
}
