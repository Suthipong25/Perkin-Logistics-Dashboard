/**
 * อ่านไฟล์รายงานที่อัปโหลด (หลายไฟล์พร้อมกัน) แล้วสร้างชุด staging: งาน + เที่ยวรถ + เที่ยวที่หายไป
 * ไม่เขียนข้อมูลใด ๆ — การบันทึกอยู่ที่ upload-service.ts
 */
import type { JobRecord, TransportRecord } from "@/types/dashboard";
import { parseUploadedExcelBuffer, stripModeSuffix } from "@/lib/excel-parser";
import { buildJobIndex } from "@/domain/jobs/job-match";
import { ServiceError } from "../service-error";
import { createJobStager, type StagedJobRow } from "./stage-jobs";
import { stageTrip, tripKeyOf, type StagedTrip } from "./stage-trip";
import { findMissingTrips, type MissingTrip } from "./missing-trips";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export interface UploadedFile {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface FileResult {
  name: string;
  fileType: string;
  fileTypeLabel: string;
  isTransport: boolean;
  totalRows: number;
  actionableCount: number;
}

export interface StagingResult {
  fileResults: FileResult[];
  failedFiles: Array<{ name: string; error: string }>;
  jobRows: StagedJobRow[];
  trips: StagedTrip[];
  missingTrips: MissingTrip[];
}

/** ไฟล์ Master (Booking Report / JOB_Daily) ยังไม่รองรับผ่านหน้าเว็บ — pipeline อ่านจาก path ตายตัว */
function isMasterFile(name: string, size: number): boolean {
  const lower = name.toLowerCase();
  if (!lower.endsWith(".xlsx")) return false;
  return lower.includes("booking report") || size > 2 * 1024 * 1024 || lower.includes("job_daily");
}

export async function stageUploadedFiles(
  files: UploadedFile[],
  existingJobs: JobRecord[],
  existingTransport: TransportRecord[],
  canUseTransport: boolean
): Promise<StagingResult> {
  const existingTrips = new Map<string, TransportRecord>();
  existingTransport.forEach((t) => {
    const key = tripKeyOf(t);
    if (key) existingTrips.set(key, t);
  });

  const jobIndex = buildJobIndex(existingJobs);
  const jobsById = new Map(existingJobs.map((j) => [String(j.id), j] as const));
  const isKnownJobNo = (key: string) => jobIndex.byNo.has(key) || jobIndex.byJoin.has(key);

  const jobStager = createJobStager(jobIndex, jobsById);
  const stagedTrips = new Map<string, StagedTrip>();
  const fileResults: FileResult[] = [];
  const failedFiles: StagingResult["failedFiles"] = [];

  for (const file of files) {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new ServiceError(413, `ไฟล์ ${file.name} มีขนาดใหญ่เกิน 15 MB`);
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (isMasterFile(file.name, buffer.length)) {
      throw new ServiceError(
        400,
        `ยังไม่รองรับการอัปโหลดไฟล์ Master หรือ .xlsx ขนาดเกิน 2MB ผ่านหน้าเว็บ (${file.name}) ไม่มีข้อมูลใดถูกบันทึก`
      );
    }

    const parsed = parseUploadedExcelBuffer(buffer, file.name, existingJobs);
    if (!parsed.ok) {
      failedFiles.push({ name: file.name, error: parsed.error || "ไม่สามารถอ่านไฟล์ได้" });
      continue;
    }

    if (parsed.isTransport && Array.isArray(parsed.transportTrips)) {
      if (!canUseTransport) {
        throw new ServiceError(403, `ไม่มีสิทธิ์อัปโหลดรายงานตารางเดินรถ (${file.name})`);
      }
      let actionable = 0;
      for (const raw of parsed.transportTrips) {
        const staged = stageTrip(raw, existingTrips.get(tripKeyOf(raw as any)), isKnownJobNo);
        if (!staged) continue;
        if (staged.actionable) actionable++;
        stagedTrips.set(staged.key, staged.trip);
      }
      fileResults.push({
        name: file.name,
        fileType: "transport",
        fileTypeLabel: "รายงานการจองรถขนส่ง (Inland Transport)",
        isTransport: true,
        totalRows: parsed.transportTrips.length,
        actionableCount: actionable,
      });
    } else if (Array.isArray(parsed.rows)) {
      const fileType = parsed.fileType || "fwd";
      let actionable = 0;
      for (const raw of parsed.rows) {
        if (jobStager.add(raw, fileType)) actionable++;
      }
      fileResults.push({
        name: file.name,
        fileType,
        fileTypeLabel: parsed.fileTypeLabel || "รายงานการขนส่ง",
        isTransport: false,
        totalRows: parsed.rows.length,
        actionableCount: actionable,
      });
    }
  }

  if (fileResults.length === 0 && failedFiles.length > 0) {
    throw new ServiceError(
      400,
      `ไม่สามารถอ่านไฟล์ที่อัปโหลดได้: ${failedFiles.map((f) => `${f.name} (${f.error})`).join(", ")}`,
      { failedFiles }
    );
  }

  // เที่ยวรถที่ผูกกับงานใหม่ในไฟล์เดียวกัน (ยังไม่อยู่ในระบบ) ก็ถือว่าผูกกับงานแล้ว
  stagedTrips.forEach((trip) => {
    const linked = stripModeSuffix(String(trip.jobNo || ""));
    if (linked && (isKnownJobNo(linked) || jobStager.has(linked))) {
      trip.hasLinkedJob = true;
      if (trip.validationNote.includes("ขนส่งทั่วไป")) {
        trip.validationNote = `เที่ยวรถใหม่ • ผูกกับ Job ${linked}`;
      }
    }
  });

  return {
    fileResults,
    failedFiles,
    jobRows: jobStager.rows(),
    trips: Array.from(stagedTrips.values()),
    missingTrips: findMissingTrips(existingTransport, new Set(existingTrips.keys()), stagedTrips),
  };
}
