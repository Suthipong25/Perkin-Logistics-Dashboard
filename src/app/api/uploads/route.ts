/**
 * ============================================================================
 * API Route: POST /api/uploads (Enhanced Multi-File & Smart Sync Engine)
 * ============================================================================
 * รองรับการทำงาน:
 *   1. JSON { action: "smart_sync", deltaJobs, trips }
 *      - บันทึกทั้งงานขนส่งหลักและเที่ยวรถพร้อมกันในคราวเดียว (One-Click Sync)
 *   2. JSON { action: "apply", deltaJobs | jobs } & { action: "apply_transport", trips }
 *      - บันทึกงานแยกตาราง (Jobs หรือ Transport)
 *   3. multipart/form-data
 *      - รองรับการอัปโหลด "หลายไฟล์พร้อมกัน" (Multi-File Drop)
 *      - รองรับ ?autoApply=true เพื่อซิงก์บันทึกทับใน Supabase ทันที
 *      - ทำงานใน Memory 100% ปลอดภัยบน Vercel Serverless
 * ============================================================================
 */
import { NextRequest, NextResponse } from "next/server";
import { getJobs, getTransport } from "@/lib/data-store";
import {
  fetchJobsFromPostgres,
  fetchTransportFromPostgres,
  upsertJobsToPostgres,
  upsertTransportToPostgres,
  getDbPool,
} from "@/lib/db";
import { parseUploadedExcelBuffer, stripModeSuffix } from "@/lib/excel-parser";
import { JobRecord, TransportRecord } from "@/types/dashboard";
import {
  mergeStagingJobRows,
  syncJobsToLocalMirror,
  syncTransportToLocalMirror,
  buildUpdatedJob,
  buildNewJob,
} from "@/lib/upload-sync-helpers";
import { AMBIGUOUS_NOTE, TEMPORARY_JOB_NOTE, buildJobIndex, isTemporaryJob, resolveByKeys } from "@/lib/job-match";
import { tripStage } from "@/lib/dashboard-helpers";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const IS_VERCEL = Boolean(process.env.VERCEL);
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_JSON_ITEMS = 10000;

function isValidJobItem(v: unknown): v is JobRecord {
  return Boolean(v && typeof v === "object" && typeof (v as JobRecord).jobNo === "string" && (v as JobRecord).jobNo.trim() !== "");
}

function isValidTripItem(v: unknown): v is TransportRecord {
  if (!v || typeof v !== "object") return false;
  const t = v as TransportRecord;
  return Boolean((typeof t.tripNo === "string" && t.tripNo.trim()) || (typeof t.transportNo === "string" && t.transportNo.trim()));
}

/** ถ้าอยู่บน Vercel หรือตั้งค่าฐานข้อมูลไว้ การบันทึกลง DB ล้มเหลว = บันทึกไม่สำเร็จ */
const isDbRequired = () => IS_VERCEL || Boolean(getDbPool());

async function getCurrentJobs(): Promise<JobRecord[]> {
  const pg = await fetchJobsFromPostgres();
  return pg && pg.length > 0 ? pg : getJobs();
}

async function getCurrentTransport(): Promise<TransportRecord[]> {
  const pg = await fetchTransportFromPostgres();
  return pg && pg.length > 0 ? pg : getTransport();
}

async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;
  const may = dataAccess(auth.user);

  try {
    const contentType = req.headers.get("content-type") || "";

    // ------------------------------------------------------------------------
    // CASE A: JSON ACTIONS (smart_sync, apply, apply_transport)
    // ------------------------------------------------------------------------
    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json({ ok: false, error: "รูปแบบ JSON ไม่ถูกต้อง" }, { status: 400 });
      }

      // 1. One-Click Smart Sync (Jobs + Transport simultaneously)
      if (body.action === "smart_sync") {
        const rawJobs = Array.isArray(body.deltaJobs)
          ? body.deltaJobs
          : Array.isArray(body.jobs)
          ? body.jobs
          : [];
        const rawTrips = Array.isArray(body.trips) ? body.trips : [];
        if (rawJobs.length > MAX_JSON_ITEMS || rawTrips.length > MAX_JSON_ITEMS) {
          return NextResponse.json({ ok: false, error: "จำนวนรายการเกินขีดจำกัดต่อคำขอ" }, { status: 413 });
        }
        const deltaJobs = rawJobs.filter(isValidJobItem);
        const tripsToUpsert = rawTrips.filter(isValidTripItem);
        if (deltaJobs.length !== rawJobs.length || tripsToUpsert.length !== rawTrips.length) {
          return NextResponse.json({ ok: false, error: "รูปแบบรายการงานหรือเที่ยวรถไม่ถูกต้อง" }, { status: 400 });
        }
        if (tripsToUpsert.length > 0 && !may.transport) {
          return NextResponse.json({ ok: false, error: "ไม่มีสิทธิ์แก้ไขข้อมูลตารางเดินรถ" }, { status: 403 });
        }

        let pgJobsSuccess = true;
        if (deltaJobs.length > 0) {
          const pgRes = await upsertJobsToPostgres(deltaJobs);
          pgJobsSuccess = pgRes.success;
          if (!pgRes.success && isDbRequired()) {
            console.error("[UPLOAD] smart_sync jobs failed:", pgRes.error);
            return NextResponse.json(
              { ok: false, error: "ไม่สามารถบันทึกงานลง PostgreSQL ได้ กรุณาลองใหม่" },
              { status: 500 }
            );
          }
        }

        if (tripsToUpsert.length > 0) {
          const pgTransRes = await upsertTransportToPostgres(tripsToUpsert);
          if (!pgTransRes.success && isDbRequired()) {
            console.error("[UPLOAD] smart_sync transport failed:", pgTransRes.error);
            return NextResponse.json(
              { ok: false, error: "ไม่สามารถบันทึกเที่ยวรถลง PostgreSQL ได้ กรุณาลองใหม่" },
              { status: 500 }
            );
          }
        }

        if (!IS_VERCEL) {
          try {
            if (deltaJobs.length > 0) await syncJobsToLocalMirror(deltaJobs);
            if (tripsToUpsert.length > 0) await syncTransportToLocalMirror(tripsToUpsert);
          } catch (mirrorErr) {
            console.warn("[UPLOAD] Local mirror sync warning:", mirrorErr);
          }
        }

        const freshJobs = pgJobsSuccess ? await getCurrentJobs() : null;
        const freshTransport = may.transport ? await getCurrentTransport() : [];

        return NextResponse.json({
          ok: true,
          saved: true,
          smartSync: true,
          jobsUpdated: deltaJobs.length,
          transportUpdated: tripsToUpsert.length,
          totalJobs: freshJobs ? freshJobs.length : undefined,
          ...(may.transport ? { totalTransport: freshTransport.length, transport: freshTransport } : {}),
          jobs: freshJobs,
          message: `ซิงก์และบันทึกข้อมูลเรียบร้อย! อัปเดตงาน ${deltaJobs.length} รายการ และเที่ยวรถ ${tripsToUpsert.length} รายการลง Supabase PostgreSQL แล้ว`,
        });
      }

      // 2. Apply Jobs Only
      if (body.action === "apply" && (Array.isArray(body.deltaJobs) || Array.isArray(body.jobs))) {
        const rawDelta = Array.isArray(body.deltaJobs) ? body.deltaJobs : null;
        const rawFull = Array.isArray(body.jobs) ? body.jobs : null;
        const rawList = rawDelta ?? rawFull ?? [];
        if (rawList.length > MAX_JSON_ITEMS) {
          return NextResponse.json({ ok: false, error: "จำนวนรายการเกินขีดจำกัดต่อคำขอ" }, { status: 413 });
        }
        const jobsToUpsert = rawList.filter(isValidJobItem);
        if (jobsToUpsert.length !== rawList.length) {
          return NextResponse.json({ ok: false, error: "รูปแบบรายการงานไม่ถูกต้อง" }, { status: 400 });
        }

        const pgResult = await upsertJobsToPostgres(jobsToUpsert);
        if (!pgResult.success && isDbRequired()) {
          console.error("[UPLOAD] apply jobs failed:", pgResult.error);
          return NextResponse.json(
            { ok: false, error: "ไม่สามารถบันทึกลงฐานข้อมูล PostgreSQL ได้ กรุณาลองใหม่" },
            { status: 500 }
          );
        }

        if (!IS_VERCEL) {
          try {
            await syncJobsToLocalMirror(jobsToUpsert, {
              fullReplace: Boolean(rawFull && !rawDelta),
              createSnapshot: true,
            });
          } catch (localErr) {
            console.warn("[UPLOAD] Local jobs mirror warning:", localErr);
          }
        }

        const freshJobs = await getCurrentJobs();
        return NextResponse.json({
          ok: true,
          saved: true,
          totalJobs: freshJobs.length,
          upsertedJobs: jobsToUpsert.length,
          jobs: freshJobs,
          message: `บันทึกข้อมูล ${jobsToUpsert.length} รายการลงระบบและ PostgreSQL เรียบร้อยแล้ว`,
        });
      }

      // 3. Apply Transport Only
      if (body.action === "apply_transport" && Array.isArray(body.trips)) {
        if (!may.transport) {
          return NextResponse.json({ ok: false, error: "ไม่มีสิทธิ์แก้ไขข้อมูลตารางเดินรถ" }, { status: 403 });
        }
        if (body.trips.length > MAX_JSON_ITEMS) {
          return NextResponse.json({ ok: false, error: "จำนวนรายการเกินขีดจำกัดต่อคำขอ" }, { status: 413 });
        }
        const tripsToUpsert = body.trips.filter(isValidTripItem);
        if (tripsToUpsert.length !== body.trips.length) {
          return NextResponse.json({ ok: false, error: "รูปแบบรายการเที่ยวรถไม่ถูกต้อง" }, { status: 400 });
        }

        const pgResult = await upsertTransportToPostgres(tripsToUpsert);
        if (!pgResult.success && isDbRequired()) {
          console.error("[UPLOAD] apply_transport failed:", pgResult.error);
          return NextResponse.json(
            { ok: false, error: "ไม่สามารถบันทึกเที่ยวรถลง PostgreSQL ได้ กรุณาลองใหม่" },
            { status: 500 }
          );
        }

        if (!IS_VERCEL) {
          try {
            await syncTransportToLocalMirror(tripsToUpsert, { createSnapshot: true });
          } catch (localErr) {
            console.warn("[UPLOAD] Local transport mirror warning:", localErr);
          }
        }

        const currentJobs = await getCurrentJobs();
        const currentTransport = await getCurrentTransport();

        return NextResponse.json({
          ok: true,
          saved: true,
          totalTransport: currentTransport.length,
          addedTrips: tripsToUpsert.filter((t: TransportRecord) => {
            const x = t as TransportRecord & { isNew?: boolean; actionType?: string };
            return x.isNew || x.actionType === "new";
          }).length,
          updatedTrips: tripsToUpsert.filter((t: TransportRecord) => {
            const x = t as TransportRecord & { isNew?: boolean; actionType?: string };
            return !x.isNew && x.actionType !== "new";
          }).length,
          transport: currentTransport,
          jobs: currentJobs,
          message: `นำเข้าเที่ยวรถสำเร็จ ${tripsToUpsert.length} รายการ ลงระบบและ PostgreSQL เรียบร้อยแล้ว`,
        });
      }

      return NextResponse.json({ ok: false, error: "ไม่รองรับ action นี้ใน JSON payload" }, { status: 400 });
    }

    // ------------------------------------------------------------------------
    // CASE B: MULTIPART / FORM-DATA (Multi-file Drop & Parsing Engine)
    // ------------------------------------------------------------------------
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const directFiles = formData.getAll("files");
      const singleFiles = formData.getAll("file");
      const rawFileList: File[] = [];

      for (const item of [...directFiles, ...singleFiles]) {
        if (item instanceof File && item.size > 0 && !rawFileList.some((f) => f.name === item.name)) {
          rawFileList.push(item);
        }
      }

      if (rawFileList.length === 0) {
        return NextResponse.json({ ok: false, error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
      }

      const autoApply = formData.get("autoApply") === "true";
      const existingJobs = await getCurrentJobs();
      const existingTransport = await getCurrentTransport();

      const existingTransMap = new Map<string, any>();
      existingTransport.forEach((t) => {
        const key = (t.tripNo || t.transportNo || "").trim().toUpperCase();
        if (key) existingTransMap.set(key, t);
      });

      const jobIndex = buildJobIndex(existingJobs);
      const jobsById = new Map(existingJobs.map((j) => [String(j.id), j] as const));
      const isKnownJobNo = (key: string) => jobIndex.byNo.has(key) || jobIndex.byJoin.has(key);

      const fileResults: Array<{
        name: string;
        fileType: string;
        fileTypeLabel: string;
        isTransport: boolean;
        totalRows: number;
        actionableCount: number;
      }> = [];

      const combinedTripsMap = new Map<string, any>();
      const combinedJobsMap = new Map<string, any>();
      const joinToPrimaryMap = new Map<string, string>();
      const failedFiles: Array<{ name: string; error: string }> = [];

      for (const file of rawFileList) {
        if (file.size > MAX_UPLOAD_BYTES) {
          return NextResponse.json(
            { ok: false, error: `ไฟล์ ${file.name} มีขนาดใหญ่เกิน 15 MB` },
            { status: 413 }
          );
        }
        const bytes = await file.arrayBuffer();
        const buffer = Buffer.from(bytes);
        const fileNameLower = file.name.toLowerCase();

        const isBookingMaster =
          fileNameLower.endsWith(".xlsx") &&
          (fileNameLower.includes("booking report") || buffer.length > 2 * 1024 * 1024);
        const isTransportMaster =
          fileNameLower.endsWith(".xlsx") && fileNameLower.includes("job_daily");

        if (isBookingMaster || isTransportMaster) {
          // ระบบยังไม่อ่านไฟล์ Master ที่อัปโหลด (pipeline อ่านจาก path ตายตัว) จึงปฏิเสธแทนการแจ้งว่าสำเร็จ
          return NextResponse.json(
            {
              ok: false,
              error: `ยังไม่รองรับการอัปโหลดไฟล์ Master หรือ .xlsx ขนาดเกิน 2MB ผ่านหน้าเว็บ (${file.name}) ไม่มีข้อมูลใดถูกบันทึก`,
            },
            { status: 400 }
          );
        }

        // Daily / Departmental reports
        const parsed = parseUploadedExcelBuffer(buffer, file.name, existingJobs);
        if (!parsed.ok) {
          failedFiles.push({ name: file.name, error: parsed.error || "ไม่สามารถอ่านไฟล์ได้" });
          continue;
        }

        if (parsed.isTransport && Array.isArray(parsed.transportTrips)) {
          if (!may.transport) {
            return NextResponse.json(
              { ok: false, error: `ไม่มีสิทธิ์อัปโหลดรายงานตารางเดินรถ (${file.name})` },
              { status: 403 }
            );
          }
          let actionableTrips = 0;
          for (const rawT of parsed.transportTrips) {
            const t = rawT as any;
            const tripKey = String(t.tripNo || t.transportNo || "").trim().toUpperCase();
            if (!tripKey) continue;
            const existingTrip = existingTransMap.get(tripKey);
            const exists = Boolean(existingTrip);

            const normD = (d: any) => (d ? String(d).trim().slice(0, 10) : "");
            const incDeliver = normD(t.deliver || t.deliverDate);
            const exDeliver = normD(existingTrip?.deliver || existingTrip?.deliverDate);
            const incPickup = normD(t.pickupDate);
            const exPickup = normD(existingTrip?.pickupDate);

            const transDiffs: string[] = [];
            if (incDeliver && incDeliver !== exDeliver) {
              transDiffs.push(`ส่งมอบ: ${exDeliver || "-"} ➔ ${incDeliver}`);
            }
            if (incPickup && incPickup !== exPickup) {
              transDiffs.push(`รับตู้: ${exPickup || "-"} ➔ ${incPickup}`);
            }
            const exDriver = String(existingTrip?.driverName || existingTrip?.driver || existingTrip?.driver_name || "").trim();
            const incDriver = String(t.driverName || t.driver || "").trim();
            const isDriverChanged = Boolean(exists && incDriver && incDriver !== exDriver);
            if (isDriverChanged) {
              transDiffs.push(`คนขับ: ${exDriver || "-"} ➔ ${incDriver}`);
            }

            const exPlate = String(existingTrip?.plateNo || existingTrip?.plate_no || "").trim();
            const incPlate = String(t.plateNo || "").trim();
            const isPlateChanged = Boolean(exists && incPlate && incPlate !== exPlate);
            if (isPlateChanged) {
              transDiffs.push(`ทะเบียน: ${exPlate || "-"} ➔ ${incPlate}`);
            }

            // ฟิลด์จากรายงาน Performance: ข้อมูลใหม่ที่ไม่ว่างและต่างจากเดิม ให้นับเป็นการอัปเดต
            const perfFields: [string, string][] = [
              ["joinNo", "Join No"],
              ["deliveryBy", "Delivery By"],
              ["deliveryActualDate", "ส่งจริง"],
              ["invoiceNo", "Inv No"],
            ];
            for (const [f, label] of perfFields) {
              const inc = String(t[f] || "").trim();
              const ex = String(existingTrip?.[f] || "").trim();
              if (exists && inc && inc !== ex) transDiffs.push(`${label}: ${ex || "-"} ➔ ${inc}`);
            }

            const isDateChanged = exists && transDiffs.length > 0;
            const isActionable = !exists || isDateChanged;
            if (isActionable) actionableTrips++;

            const linkedJobClean = String(t.jobNo || "").trim().toUpperCase();
            const hasLinkedJob = Boolean(linkedJobClean && isKnownJobNo(linkedJobClean));

            const enriched = {
              ...t,
              id: `trans-${tripKey}`,
              actionType: exists ? "update" : "new",
              isNew: !exists,
              isDateChanged,
              isDriverChanged,
              isPlateChanged,
              oldDeliverDate: exDeliver || null,
              dateChangeDiff: transDiffs.join(" • "),
              hasLinkedJob,
              validationStatus: "valid",
              validationNote: !exists
                ? hasLinkedJob
                  ? `เที่ยวรถใหม่ • ผูกกับ Job ${linkedJobClean}`
                  : "เที่ยวรถใหม่ • ขนส่งทั่วไป"
                : isDateChanged
                ? `🔄 อัปเดตข้อมูล: ${transDiffs.join(" • ")}`
                : "⚪ เที่ยวเดิมในระบบ (ข้อมูลตรงกัน)",
            };

            combinedTripsMap.set(tripKey, enriched);
          }

          fileResults.push({
            name: file.name,
            fileType: "transport",
            fileTypeLabel: "รายงานการจองรถขนส่ง (Inland Transport)",
            isTransport: true,
            totalRows: parsed.transportTrips.length,
            actionableCount: actionableTrips,
          });
        } else if (Array.isArray(parsed.rows)) {
          let actionableJobs = 0;
          for (const rawR of parsed.rows) {
            const r = rawR as any;
            const rawKey = stripModeSuffix(String(r.jobNo || ""));
            const rawJoin = stripModeSuffix(String(r.joinNo || ""));
            if (!rawKey && !rawJoin) continue;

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
              : (rawKey && joinToPrimaryMap.get(rawKey)) ||
                (rawJoin && joinToPrimaryMap.get(rawJoin)) ||
                rawKey ||
                rawJoin;

            if (rawKey) joinToPrimaryMap.set(rawKey, canonicalKey);
            if (rawJoin) joinToPrimaryMap.set(rawJoin, canonicalKey);

            const isExp = /^(SH)?(SE|AE)/i.test(canonicalKey);
            const opDate = isExp
              ? String(r.etd || r.submitDate || r.eta || "")
              : String(r.eta || r.submitDate || r.etd || "");

            const isPastOrOld = !exists && Boolean(opDate && opDate < "2026-01-01");
            const hasValidCustomer = Boolean(
              r.customer && !["-", "—", "ลูกค้าใหม่"].includes(String(r.customer).trim())
            );
            const isTemporary = !exists && isTemporaryJob(r);
            const isBlankDummy =
              isTemporary ||
              (!exists &&
                !hasValidCustomer &&
                !r.containerType &&
                !r.grossWeight &&
                !r.bl &&
                !r.commodity);
            const isGenuineNew = !exists && !isPastOrOld && !isBlankDummy;

            const isActionable =
              isGenuineNew ||
              (exists &&
                !matched.ambiguous &&
                (Boolean(r.isDateChanged) ||
                  Boolean(r.isStatusChanged) ||
                  Boolean(r.isCustomsChanged) ||
                  Boolean(r.isChanged)));
            if (isActionable) actionableJobs++;

            const currentStg = {
              ...r,
              jobNo: canonicalKey,
              joinNo:
                rawJoin && rawJoin !== canonicalKey
                  ? rawJoin
                  : rawKey !== canonicalKey
                  ? rawKey
                  : r.joinNo || "",
              fileType: parsed.fileType || "fwd",
              targetId: existing?.id,
              isAmbiguous: matched.ambiguous,
              ...(matched.ambiguous ? { validationNote: AMBIGUOUS_NOTE } : {}),
              ...(isTemporary ? { validationNote: TEMPORARY_JOB_NOTE } : {}),
              isPastOrOld,
              isBlankDummy,
              isGenuineNew,
            };

            if (combinedJobsMap.has(canonicalKey)) {
              combinedJobsMap.set(
                canonicalKey,
                mergeStagingJobRows(combinedJobsMap.get(canonicalKey), currentStg)
              );
            } else {
              combinedJobsMap.set(canonicalKey, currentStg);
            }
          }

          fileResults.push({
            name: file.name,
            fileType: parsed.fileType || "fwd",
            fileTypeLabel: parsed.fileTypeLabel || "รายงานการขนส่ง",
            isTransport: false,
            totalRows: parsed.rows.length,
            actionableCount: actionableJobs,
          });
        }
      }

      if (fileResults.length === 0 && failedFiles.length > 0) {
        return NextResponse.json(
          {
            ok: false,
            error: `ไม่สามารถอ่านไฟล์ที่อัปโหลดได้: ${failedFiles.map((f) => `${f.name} (${f.error})`).join(", ")}`,
            failedFiles,
          },
          { status: 400 }
        );
      }

      // Check transport links to jobs
      combinedTripsMap.forEach((trip) => {
        const linkedJobClean = stripModeSuffix(String(trip.jobNo || ""));
        if (
          linkedJobClean &&
          (isKnownJobNo(linkedJobClean) || combinedJobsMap.has(linkedJobClean))
        ) {
          trip.hasLinkedJob = true;
          if (trip.validationNote.includes("ขนส่งทั่วไป")) {
            trip.validationNote = `เที่ยวรถใหม่ • ผูกกับ Job ${linkedJobClean}`;
          }
        }
      });

      const allTransportTrips = Array.from(combinedTripsMap.values());
      const allJobRows = Array.from(combinedJobsMap.values());

      // เที่ยวรถที่มีในระบบแต่ไม่อยู่ในไฟล์ที่อัปโหลด (ให้ตรวจเท่านั้น ไม่ลบอัตโนมัติ)
      // ตรวจเฉพาะเดือน (จากเลข TSyymm) ที่อยู่ในช่วงวันที่ของรายงานทั้งเดือน — รายงานบางช่วง (เช่นรายสัปดาห์)
      // จึงไม่ตรวจเดือนที่ครอบคลุมไม่ครบ เพื่อไม่ให้แจ้งเตือนผิด และข้ามเที่ยวที่ยกเลิกแล้ว
      const tsMonth = (key: string) => {
        const m = key.match(/^TS(\d{2})(\d{2})/);
        return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `20${m[1]}-${m[2]}` : null;
      };
      let rangeFrom = "";
      let rangeTo = "";
      const widen = (from?: string | null, to?: string | null) => {
        if (from && (!rangeFrom || from < rangeFrom)) rangeFrom = from;
        if (to && (!rangeTo || to > rangeTo)) rangeTo = to;
      };
      const newTripsByJob = new Map<string, string[]>();
      combinedTripsMap.forEach((t, key) => {
        // ช่วงจากหัวรายงาน ถ้าไม่มีใช้วันจองต่ำสุด–สูงสุดในไฟล์
        if (t.reportFrom && t.reportTo) widen(t.reportFrom, t.reportTo);
        else widen(t.bookingDate, t.bookingDate);
        const jn = String(t.jobNo || "").trim().toUpperCase();
        if (jn && !existingTransMap.has(key)) newTripsByJob.set(jn, [...(newTripsByJob.get(jn) || []), key]);
      });
      const monthFullyCovered = (ym: string) => {
        if (!rangeFrom || !rangeTo) return false;
        const [y, m] = ym.split("-").map(Number);
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return rangeFrom <= `${ym}-01` && rangeTo >= `${ym}-${String(lastDay).padStart(2, "0")}`;
      };
      const missingTrips =
        allTransportTrips.length === 0
          ? []
          : existingTransport
              .map((t: any) => ({ t, key: String(t.tripNo || t.transportNo || "").trim().toUpperCase() }))
              .filter(({ t, key }) => {
                if (!key || combinedTripsMap.has(key)) return false;
                const mo = tsMonth(key);
                if (!mo || !monthFullyCovered(mo)) return false;
                return tripStage(t) !== "Cancelled";
              })
              .map(({ t, key }) => {
                const jobNo = String(t.jobNo || "").trim();
                // เสนอว่า "ออกเลขใหม่" เฉพาะเมื่องานเดียวกันมีเที่ยวใหม่ในไฟล์ที่ระบบยังไม่มี
                const renumbered = jobNo ? newTripsByJob.get(jobNo.toUpperCase()) : undefined;
                return {
                  tripNo: key,
                  jobNo: jobNo || null,
                  customer: t.customer || "",
                  status: t.status || "",
                  deliverDate: t.deliverDate || t.deliver || null,
                  hint: renumbered
                    ? `งานนี้มีเที่ยวใหม่ในไฟล์เป็น ${renumbered.join(", ")} (น่าจะออกเลขใหม่)`
                    : "ไม่พบในไฟล์ — อาจถูกลบหรือยกเลิกในระบบ FWD",
                };
              })
              .sort((a: { tripNo: string }, b: { tripNo: string }) => a.tripNo.localeCompare(b.tripNo));

      // If Auto-Apply is requested: save immediately without waiting for preview
      if (autoApply) {
        const actionableJobsToApply: JobRecord[] = [];
        for (const stg of allJobRows) {
          if (stg.isAmbiguous) continue;
          if (
            stg.actionType === "update" &&
            (stg.isDateChanged || stg.isStatusChanged || stg.isCustomsChanged || stg.isChanged)
          ) {
            const existing = jobsById.get(String(stg.targetId));
            if (existing) {
              actionableJobsToApply.push(buildUpdatedJob(existing, stg));
            }
          } else if (stg.isGenuineNew && stg.actionType === "new") {
            actionableJobsToApply.push(buildNewJob(stg, existingJobs.length));
          }
        }

        const actionableTripsToApply = allTransportTrips.filter(
          (t) => t.isNew || t.isDateChanged || t.isDriverChanged || (t as any).isPlateChanged
        );

        const jobsResult = await upsertJobsToPostgres(actionableJobsToApply);
        if (!jobsResult.success && isDbRequired()) {
          console.error("[UPLOAD] autoApply jobs failed:", jobsResult.error);
          return NextResponse.json(
            { ok: false, error: "ซิงก์อัตโนมัติไม่สำเร็จ บันทึกงานไม่ได้ กรุณาลองใหม่" },
            { status: 500 }
          );
        }
        const tripsResult = await upsertTransportToPostgres(actionableTripsToApply);
        if (!tripsResult.success && isDbRequired()) {
          console.error("[UPLOAD] autoApply transport failed:", tripsResult.error);
          const savedNote = actionableJobsToApply.length > 0 ? " (ส่วนงานบันทึกแล้ว)" : "";
          return NextResponse.json(
            { ok: false, error: `ซิงก์อัตโนมัติไม่สำเร็จ บันทึกเที่ยวรถไม่ได้${savedNote} กรุณาลองใหม่` },
            { status: 500 }
          );
        }

        if (!IS_VERCEL) {
          try {
            if (actionableJobsToApply.length > 0) await syncJobsToLocalMirror(actionableJobsToApply);
            if (actionableTripsToApply.length > 0) await syncTransportToLocalMirror(actionableTripsToApply);
          } catch (mirrorErr) {
            console.warn("[UPLOAD] Local mirror sync warning:", mirrorErr);
          }
        }

        const freshJobs = await getCurrentJobs();
        const freshTransport = may.transport ? await getCurrentTransport() : [];
        const ambiguousCount = allJobRows.filter((r) => r.isAmbiguous).length;

        return NextResponse.json({
          ok: true,
          autoApplied: true,
          filesCount: rawFileList.length,
          files: fileResults,
          ...(failedFiles.length > 0 ? { failedFiles } : {}),
          jobsUpdated: actionableJobsToApply.length,
          transportUpdated: actionableTripsToApply.length,
          totalJobs: freshJobs.length,
          ...(may.transport ? { totalTransport: freshTransport.length, transport: freshTransport } : {}),
          jobs: freshJobs,
          ...(allTransportTrips.length > 0 ? { missingTrips } : {}),
          message:
            `⚡ ซิงก์อัตโนมัติสำเร็จ ${fileResults.length} ไฟล์! อัปเดตงาน ${actionableJobsToApply.length} รายการ และเที่ยวรถ ${actionableTripsToApply.length} เที่ยวลง Supabase ทันที` +
            (ambiguousCount > 0 ? ` • ข้าม ${ambiguousCount} งานที่เลขซ้ำและระบุแถวไม่ได้` : "") +
            (failedFiles.length > 0 ? ` • อ่านไม่ได้ ${failedFiles.length} ไฟล์` : ""),
        });
      }

      // Return unified Staging preview
      const hasTransport = allTransportTrips.length > 0;
      const hasJobs = allJobRows.length > 0;

      return NextResponse.json({
        ok: true,
        multiple: rawFileList.length > 1,
        filesCount: rawFileList.length,
        files: fileResults,
        ...(failedFiles.length > 0 ? { failedFiles } : {}),
        hasTransport,
        hasJobs,
        isTransport: hasTransport && !hasJobs,
        totalRows: allJobRows.length,
        rows: allJobRows,
        transportTrips: allTransportTrips,
        ...(allTransportTrips.length > 0 ? { missingTrips } : {}),
        message:
          `อ่านข้อมูลสำเร็จ ${fileResults.length} ไฟล์ (${allJobRows.length} งาน • ${allTransportTrips.length} เที่ยวรถ)` +
          (failedFiles.length > 0 ? ` • อ่านไม่ได้ ${failedFiles.length} ไฟล์` : ""),
      });
    }

    return NextResponse.json(
      { ok: false, error: "รองรับเฉพาะ multipart/form-data หรือ JSON" },
      { status: 400 }
    );
  } catch (err: unknown) {
    console.error("[UPLOAD] unexpected error:", err);
    return NextResponse.json(
      { ok: false, error: "เกิดข้อผิดพลาดในการประมวลผลไฟล์" },
      { status: 500 }
    );
  }
}

export const POST = withActivityLog("อัปโหลด/ซิงก์ FWD", postHandler, {
  // พรีวิวไฟล์ (ยังไม่บันทึก) ไม่ต้องเก็บ log
  skip: (b) => b?.ok !== false && !b?.saved && !b?.autoApplied,
});
