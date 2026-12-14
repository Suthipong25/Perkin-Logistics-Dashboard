/**
 * แปลงแถวจาก /api/uploads (rows) เป็น StagingRecord สำหรับตารางพรีวิว
 * - จับคู่กับงานเดิม (targetId จาก server ก่อน, ไม่งั้นค้นจากเลขงาน/Join)
 * - คำนวณสิ่งที่เปลี่ยน (วันที่ / ใบขน / สถานะ / ข้อมูลทั่วไป) และข้อความ note ให้ผู้ใช้ตรวจ
 * ฟังก์ชันล้วน (ไม่มี state) จึงทดสอบได้โดยไม่ต้อง render component
 */
import type { JobRecord } from "@/types/dashboard";
import { AMBIGUOUS_NOTE, TEMPORARY_JOB_NOTE, isTemporaryJob, resolveByKeys, type JobIndex } from "@/domain/jobs/job-match";
import { customsRank } from "@/domain/jobs/job-merge";
import type { StagingRecord } from "./types";

export interface StagingBuildContext {
  jobIndex: JobIndex;
  jobsById: Map<string, JobRecord>;
  /** ไฟล์ที่อัปโหลดเป็นรายงานใบขน (ใช้ตัดสินแถวที่ไม่มี fileType) */
  isCustomsDetected: boolean;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- แถวจาก API ยังไม่มี type กลาง */
export function toStagingRecord(r: any, idx: number, ctx: StagingBuildContext): StagingRecord {
  const { jobIndex, jobsById, isCustomsDetected } = ctx;
  const effectiveKey = (r.jobNo || r.joinNo || "")
    .replace(/\s*\((SEA|AIR)\)\s*$/i, "")
    .toUpperCase();
  const fromServer = r.targetId ? jobsById.get(String(r.targetId)) : undefined;
  const matched = fromServer
    ? { job: fromServer, ambiguous: false }
    : r.isAmbiguous
    ? { job: undefined, ambiguous: true }
    : resolveByKeys(jobIndex, effectiveKey, r.joinNo, r);
  const existing = matched.job;
  const isAmbiguous = matched.ambiguous;
  const existsInMaster = Boolean(existing) || isAmbiguous;
  const rowIsCustoms = r.fileType
    ? r.fileType === "customs"
    : Boolean(r.declarationNo || r.customsStatus || isCustomsDetected);

  const isExportJob = /^(SH)?(SE|AE)/i.test(effectiveKey);
  const opDate = isExportJob
    ? r.etd || r.submitDate || r.eta || ""
    : r.eta || r.submitDate || r.etd || "";
  const isPastOrOld =
    !existsInMaster && Boolean(opDate && opDate < "2026-01-01");
  const hasValidCustomer = Boolean(
    r.customer && !["-", "—", "ลูกค้าใหม่"].includes(String(r.customer).trim())
  );
  const isTemporary = !existsInMaster && isTemporaryJob(r);
  const isBlankDummy =
    isTemporary ||
    (!existsInMaster &&
      !hasValidCustomer &&
      !r.containerType &&
      !r.grossWeight &&
      !r.bl &&
      !r.commodity);
  const isGenuineNew = !existsInMaster && !isPastOrOld && !isBlankDummy;

  const normDate = (d?: string | null) =>
    d ? String(d).trim().slice(0, 10) : "";
  const normTime = (t?: string | null) =>
    t && t.trim() !== "00:00" ? t.trim() : "";

  const incEtd = normDate(
    r.etd || (isExportJob && !rowIsCustoms ? r.submitDate : null)
  );
  const incEta = normDate(r.eta);
  const incTime = normTime(r.flightTime);

  const exEtd = normDate(existing?.etd || existing?.submitDate);
  const exEta = normDate(existing?.eta);
  const exTime = normTime(existing?.flightTime);

  const dateDiffs: string[] = [];
  if (incEtd && incEtd !== exEtd)
    dateDiffs.push(`ETD: ${exEtd || "-"} ➔ ${incEtd}`);
  if (incEta && incEta !== exEta)
    dateDiffs.push(`ETA: ${exEta || "-"} ➔ ${incEta}`);
  if (incTime && exTime && incTime !== exTime)
    dateDiffs.push(`เวลา: ${exTime} ➔ ${incTime}`);
  const isDateChanged = Boolean(existing) && dateDiffs.length > 0;
  const dateChangeDiff = dateDiffs.join(" • ");

  const customsDiffs: string[] = [];
  const isInvalidDecl = (d?: string | null) =>
    !d ||
    [
      "-",
      "—",
      "N/A",
      "NONE",
      "NULL",
      "NORMAL",
      "GENERAL",
      "IMPORT",
      "EXPORT",
      "TRANSIT",
      "RE-EXPORT",
    ].includes(String(d).trim().toUpperCase());
  const incomingDeclaration = r.declarationNo?.trim();
  const existingDeclaration = existing?.declarationNo?.trim();
  if (
    !isInvalidDecl(incomingDeclaration) &&
    incomingDeclaration !== existingDeclaration
  ) {
    customsDiffs.push(
      `เลขใบขน: ${existingDeclaration || "-"} ➔ ${incomingDeclaration}`
    );
  }
  const incClearDate = normDate(r.clearDate);
  const exClearDate = normDate(existing?.clearDate);
  if (incClearDate && incClearDate !== exClearDate) {
    customsDiffs.push(
      `วันตรวจปล่อย: ${exClearDate || "-"} ➔ ${incClearDate}`
    );
  }
  const effectiveExCustoms =
    existing?.customsStatus ||
    ([
      "0109",
      "0209",
      "0309",
      "0409",
    ].includes(String(existing?.updateStatus || ""))
      ? String(existing?.updateStatus)
      : null) ||
    (existing?.cleared || existing?.status === "Completed"
      ? "0409"
      : existing?.customsFiled || existing?.declarationNo
      ? "0309"
      : null);
  if (
    existing &&
    r.customsStatus &&
    customsRank(r.customsStatus) > customsRank(effectiveExCustoms)
  ) {
    customsDiffs.push(
      `สถานะใบขน: ${effectiveExCustoms || "-"} ➔ ${r.customsStatus}`
    );
  }
  const isCustomsChanged = Boolean(existing) && customsDiffs.length > 0;
  const customsChangeDiff = customsDiffs.join(" • ");

  const incStatus = r.status || "";
  const incStatusDetail = r.statusDetail || "";
  const exStatus = existing?.status || "";
  const exStatusDetail = existing?.statusDetail || "";
  const isStatusChanged = Boolean(
    existing &&
      r.hasExplicitStatus &&
      incStatus &&
      (incStatus !== exStatus ||
        (incStatusDetail && incStatusDetail !== exStatusDetail))
  );
  const statusChangeDiff = isStatusChanged
    ? `สถานะ: ${exStatusDetail || exStatus || "-"} ➔ ${
        incStatusDetail || incStatus
      }`
    : "";

  const metaDiffs: string[] = [];
  const incCust = String(r.customer || "").trim();
  const exCust = String(existing?.customer || "").trim();
  const isCustChanged = Boolean(
    existsInMaster &&
      incCust &&
      incCust !== "—" &&
      incCust !== "ลูกค้าใหม่" &&
      incCust !== exCust
  );
  if (isCustChanged) {
    metaDiffs.push(`ลูกค้า: ${exCust || "-"} ➔ ${incCust}`);
  }
  const incBl = String(r.bl || r.mbl || r.hbl || "").trim();
  const exBl = String(existing?.mbl || existing?.bl || existing?.hbl || "").trim();
  const hasBlCol = Boolean(r.hasBlColumn);
  if (existsInMaster && incBl && incBl !== "—" && incBl !== exBl) {
    metaDiffs.push(`BL: ${exBl || "-"} ➔ ${incBl}`);
  } else if (existsInMaster && !incBl && exBl && hasBlCol) {
    metaDiffs.push(`BL: ${exBl} ➔ (ล้างค่า B/L)`);
  }
  const incInv = String(r.invoiceNo || "").trim();
  const exInv = String(existing?.invoiceNo || "").trim();
  if (existsInMaster && incInv && incInv !== "—" && incInv !== exInv) {
    metaDiffs.push(`INV: ${exInv || "-"} ➔ ${incInv}`);
  }
  const incCntr = String(r.containerType || "").trim();
  const exCntr = String(existing?.containerType || "").trim();
  if (existsInMaster && incCntr && incCntr !== "—" && incCntr !== exCntr) {
    metaDiffs.push(`Volume: ${exCntr || "-"} ➔ ${incCntr}`);
  }
  const incComm = String(r.commodity || "").trim();
  const exComm = String(existing?.commodity || "").trim();
  if (existsInMaster && incComm && incComm !== "—" && incComm !== exComm) {
    metaDiffs.push(`สินค้า: ${exComm || "-"} ➔ ${incComm}`);
  }
  const incCs = String(r.csName || "").trim();
  const exCs = String(existing?.csName || "").trim();
  if (existsInMaster && incCs && incCs !== "—" && incCs !== exCs) {
    metaDiffs.push(`CS: ${exCs || "-"} ➔ ${incCs}`);
  }
  const isMetaChanged = Boolean(existing) && metaDiffs.length > 0;
  const metaChangeDiff = metaDiffs.join(" • ");

  let note =
    r.validationNote || (!effectiveKey ? "ไม่มีเลข Job No" : undefined);
  let vStatus: "valid" | "warning" =
    r.declarationNo || r.etd || r.eta || effectiveKey
      ? "valid"
      : "warning";

  if (existsInMaster) {
    if (isDateChanged || isCustomsChanged || isStatusChanged || isMetaChanged || r.isChanged) {
      vStatus = "valid";
      note = `🔄 อัปเดต: ${[
        statusChangeDiff,
        dateChangeDiff,
        customsChangeDiff,
        metaChangeDiff,
      ]
        .filter(Boolean)
        .join(" • ")} (อัปเดตทับงานเดิม ไม่เพิ่มแถวใหม่)`;
    } else {
      note =
        "⚪ งานเดิมในระบบแล้ว (ไม่มีข้อมูลใบขน สถานะ หรือกำหนดการเปลี่ยนแปลง)";
    }
  } else {
    if (isPastOrOld) {
      vStatus = "warning";
      note = `งานย้อนหลังเดือนเก่า (${opDate.slice(
        0,
        7
      )}) — ปลดเลือกอัตโนมัติเพื่อป้องกันยอดเดือนเก่าบวม`;
    } else if (isBlankDummy) {
      vStatus = "warning";
      note = isTemporary
        ? TEMPORARY_JOB_NOTE
        : `งานว่างเปล่า (ไม่มีตู้/สินค้า/BL) — ปลดเลือกอัตโนมัติ`;
    } else {
      note = `งานใหม่ประจำงวด (${opDate.slice(0, 7) || "2026-11"})`;
    }
  }

  if (isAmbiguous) {
    vStatus = "warning";
    note = AMBIGUOUS_NOTE;
  }

  return {
    id: r.id || `row-${idx}-${effectiveKey}`,
    targetId: existing?.id,
    isAmbiguous,
    jobNo: effectiveKey,
    joinNo: r.joinNo || undefined,
    actionType: (existsInMaster ? "update" : "new") as "update" | "new",
    fileType: (rowIsCustoms ? "customs" : "fwd") as "customs" | "fwd",
    customer:
      r.customer && r.customer !== "—"
        ? r.customer
        : existsInMaster
        ? existing?.customer || "—"
        : "ลูกค้าใหม่",
    declarationNo:
      r.declarationNo &&
      ![
        "NORMAL",
        "GENERAL",
        "IMPORT",
        "EXPORT",
        "RE-EXPORT",
        "TRANSIT",
      ].includes(r.declarationNo.trim().toUpperCase())
        ? r.declarationNo
        : undefined,
    invoiceNo: r.invoiceNo || undefined,
    status:
      r.status ||
      (r.customsStatus === "0409" ? "Completed" : "In Progress"),
    statusDetail: r.statusDetail || undefined,
    statusRaw: r.statusRaw || undefined,
    hasExplicitStatus: Boolean(r.hasExplicitStatus),
    clearDate: r.clearDate || null,
    customsStatus: r.customsStatus || null,
    etd: r.etd || (rowIsCustoms ? null : r.submitDate) || null,
    eta: r.eta || null,
    submitDate: r.submitDate || null,
    containerType: r.containerType || undefined,
    grossWeight: r.grossWeight ?? null,
    cbm: r.cbm ?? null,
    csName: r.csName || undefined,
    bl: r.bl || undefined,
    mbl: r.mbl || undefined,
    hbl: r.hbl || undefined,
    hasBlColumn: Boolean(r.hasBlColumn),
    commodity: r.commodity || undefined,
    carrier: r.carrier || undefined,
    vessel: r.vessel || r.feeder || undefined,
    feeder: r.feeder || r.vessel || undefined,
    flightNo: r.flightNo || undefined,
    flightTime: r.flightTime || undefined,
    linerBooking: r.linerBooking || undefined,
    pol: r.pol || undefined,
    pod: r.pod || undefined,
    terminal: r.terminal || undefined,
    shed: r.shed || undefined,
    depoPort: r.depoPort || undefined,
    placeOfDelivery: r.placeOfDelivery || undefined,
    loadingDate: r.loadingDate || undefined,
    isPastOrOld,
    isBlankDummy,
    isGenuineNew,
    isDateChanged,
    isCustomsChanged: isCustomsChanged || isMetaChanged,
    isStatusChanged,
    isChanged: !isAmbiguous && Boolean(isDateChanged || isCustomsChanged || isStatusChanged || isMetaChanged || r.isChanged),
    oldStatus: exStatusDetail || exStatus || null,
    statusChangeDiff,
    customsChangeDiff: [customsChangeDiff, metaChangeDiff].filter(Boolean).join(" • "),
    oldEtd: exEtd || null,
    oldEta: exEta || null,
    oldFlightTime: exTime || null,
    dateChangeDiff,
    validationStatus: vStatus,
    validationNote: note,
  };
}

export function buildStagingRecords(rows: any[], ctx: StagingBuildContext): StagingRecord[] {
  return rows.map((r, idx) => toStagingRecord(r, idx, ctx));
}
