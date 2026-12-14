/**
 * รวมข้อมูลจากไฟล์อัปโหลดเข้ากับงานในระบบ (ใช้ร่วมกันทั้งหน้า staging ฝั่ง client และ API ฝั่ง server)
 */
import type { JobRecord } from "@/types/dashboard";
import { classifyJob, isStageAdvance, stageOf } from "@/domain/jobs/job-status";

/** ลำดับขั้นพิธีการศุลกากร (ใช้ตรวจว่าสถานะใบขนขยับไปข้างหน้าหรือไม่) */
export const customsRank = (s?: string | null) =>
  ["0109", "0209", "0309", "0409"].indexOf(s || "");

const INVALID_DECL_VALUES = [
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
];

/**
 * แปลง Staging Record และผสานลงใน Job เดิมที่มีอยู่ (ใช้ร่วมกันทั้งฝั่ง Client และ Server)
 */
export function buildUpdatedJob(existing: JobRecord, stg: any): JobRecord {
  const updated = { ...existing };
  if (stg.etd) updated.etd = stg.etd;
  if (stg.eta) updated.eta = stg.eta;
  if (stg.clearDate) updated.clearDate = stg.clearDate;
  if (stg.flightTime) updated.flightTime = stg.flightTime;
  if (stg.vessel) updated.vessel = stg.vessel;
  if (stg.feeder) updated.feeder = stg.feeder;
  if (stg.flightNo || stg.flight)
    (updated as any).flightNo = stg.flightNo || stg.flight;
  if (stg.carrier) updated.carrier = stg.carrier;
  if (stg.bl && stg.bl !== "—") {
    updated.bl = stg.bl;
    updated.mbl = stg.mbl || stg.bl;
  } else if (stg.fileType !== "customs" && stg.hasBlColumn && !stg.bl && !stg.mbl && !stg.hbl) {
    // ล้าง B/L เฉพาะเมื่อไฟล์มีคอลัมน์ B/L จริงและเว้นว่าง
    updated.bl = "";
    updated.mbl = "";
    updated.hbl = "";
  }
  if (stg.mbl && stg.mbl !== "—") updated.mbl = stg.mbl;
  else if (stg.fileType !== "customs" && stg.hasBlColumn && !stg.mbl) updated.mbl = "";
  if (stg.hbl && stg.hbl !== "—") updated.hbl = stg.hbl;
  else if (stg.fileType !== "customs" && stg.hasBlColumn && !stg.hbl) updated.hbl = "";
  if (stg.invoiceNo && stg.invoiceNo !== "—") updated.invoiceNo = stg.invoiceNo;
  if (stg.csName && stg.csName !== "—") updated.csName = stg.csName;
  if (
    stg.customer &&
    stg.customer !== "—" &&
    stg.customer !== "ลูกค้าใหม่"
  ) {
    updated.customer = stg.customer;
    updated.consignee = stg.customer;
  }
  if (stg.commodity) updated.commodity = stg.commodity;
  if (stg.containerType) updated.containerType = stg.containerType;
  if (stg.grossWeight !== null && stg.grossWeight !== undefined) updated.grossWeight = stg.grossWeight;
  if (stg.cbm !== null && stg.cbm !== undefined) updated.cbm = stg.cbm;

  // กันสถานะถอยหลัง: ใช้สถานะใหม่เฉพาะเมื่อเดินหน้า (หรือยกเลิกงาน)
  const stgStage = classifyJob({
    status: stg.status,
    statusDetail: stg.statusDetail || "",
    statusRaw: stg.statusRaw || "",
  } as JobRecord);
  if (stg.isStatusChanged && stg.hasExplicitStatus && stg.status && isStageAdvance(classifyJob(existing), stgStage)) {
    updated.status = stg.status;
    if (stg.statusDetail) updated.statusDetail = stg.statusDetail;
    if (stg.statusRaw) updated.statusRaw = stg.statusRaw;
    if (stg.status === "Completed") {
      updated.cleared = true;
      updated.doReleased = true;
      updated.draftCustoms = true;
      updated.customsFiled = true;
      updated.nextAction = "นำส่งสินค้าเรียบร้อย";
    }
  }

  const decl = String(stg.declarationNo || "").trim();
  if (decl && !INVALID_DECL_VALUES.includes(decl.toUpperCase())) {
    updated.declarationNo = decl;
    updated.draftCustoms = true;
    updated.customsFiled = true;
    if (!updated.customsDate)
      updated.customsDate = stg.submitDate || stg.clearDate || null;
  }

  if (stg.customsStatus && customsRank(stg.customsStatus) > customsRank(updated.customsStatus)) {
    updated.customsStatus = stg.customsStatus;
    if (stg.customsStatus === "0409") {
      updated.cleared = true;
      updated.doReleased = true;
      updated.draftCustoms = true;
      updated.customsFiled = true;
      updated.status = "Completed";
      updated.statusDetail = "Job Complete";
      updated.nextAction = "นำส่งสินค้าเรียบร้อย";
    }
  }

  if (stg.isDateChanged) {
    const isExp = /^(SH)?(SE|AE)/i.test(updated.jobNo || "");
    const finalOpDate = isExp
      ? updated.etd || updated.submitDate || updated.eta
      : updated.eta || updated.submitDate || updated.etd;
    if (finalOpDate) {
      updated.jobDate = finalOpDate;
      updated.month = finalOpDate.slice(0, 7);
    }
  }

  return updated;
}

/**
 * สร้าง JobRecord ใหม่จาก Staging Record (ใช้ร่วมกันทั้งฝั่ง Client และ Server)
 */
export function buildNewJob(stg: any, currentTotalJobs: number): JobRecord {
  const isExp = /^(SH)?(SE|AE)/i.test(stg.jobNo);
  const isAir = /^(SH)?(AE|AI)/i.test(stg.jobNo);
  const isTrans = /^(SH)?(TS|SHT)/i.test(stg.jobNo);
  const svc = (
    isTrans
      ? "Transport"
      : isAir
      ? isExp
        ? "AIR Export"
        : "AIR Import"
      : isExp
      ? "SEA Export"
      : "SEA Import"
  ) as JobRecord["service"];

  // วันอ้างอิง: ขาออก ETD / ขาเข้า ETA → วันยื่น → วันเปิดงาน (JOB DATE ในรายงาน Booking List)
  const finalDate =
    (isExp ? stg.etd || stg.submitDate || stg.eta : stg.eta || stg.submitDate || stg.etd) || stg.jobDate || null;
  // ไม่มีวันที่เลย: ใช้ yymm จากเลขงาน (SHSI2611xxxx → 2026-11) แทนการเดาเดือน
  const noMonth = String(stg.jobNo || "").match(/^[A-Z]+(\d{2})(\d{2})/i);
  const opMonth = finalDate
    ? finalDate.slice(0, 7)
    : noMonth && +noMonth[2] >= 1 && +noMonth[2] <= 12
    ? `20${noMonth[1]}-${noMonth[2]}`
    : "2026-11";
  const resolvedStatus = (
    stg.hasExplicitStatus && stg.status
      ? stg.status
      : stg.customsStatus === "0409"
      ? "Completed"
      : "In Progress"
  ) as JobRecord["status"];
  const resolvedDetail =
    stg.statusDetail ||
    (resolvedStatus === "Completed"
      ? "Job Complete"
      : resolvedStatus === "Booking"
      ? "Job Booking"
      : resolvedStatus === "Cancelled"
      ? "Job Cancelled"
      : "Job Control");
  const isDone = resolvedStatus === "Completed";

  return {
    id: `Upload_${opMonth}_${stg.jobNo}`,
    jobNo: stg.jobNo,
    joinNo: stg.joinNo || undefined,
    service: svc,
    serviceLabel: svc,
    status: resolvedStatus,
    statusDetail: resolvedDetail,
    statusRaw: stg.statusRaw || resolvedDetail,
    customer: stg.customer || "—",
    consignee: stg.customer && stg.customer !== "—" ? stg.customer : "",
    bl: stg.bl || "",
    mbl: stg.mbl || "",
    hbl: stg.hbl || "",
    invoiceNo: stg.invoiceNo || "",
    declarationNo: stg.declarationNo || "",
    etd: stg.etd || null,
    eta: stg.eta || null,
    month: opMonth,
    year: 2026,
    ageDays: null,
    flags: [],
    jobDate: finalDate || null,
    draftCustoms:
      isDone || Boolean(stg.declarationNo) || Boolean(stg.customsStatus),
    customsFiled: isDone || Boolean(stg.declarationNo),
    doReleased: isDone,
    cleared: isDone,
    advanceDoc: false,
    draftDate: null,
    customsDate: stg.fileType === "customs" ? stg.submitDate || null : null,
    doDate: null,
    clearDate: stg.clearDate || null,
    advanceDate: null,
    sourceRow: currentTotalJobs + 1,
    customsStatus: stg.customsStatus || (isDone ? "0409" : null),
    csName: stg.csName || "",
    containerType: stg.containerType || undefined,
    vessel: stg.vessel || undefined,
    feeder: stg.feeder || undefined,
    carrier: stg.carrier || undefined,
    flightNo: stg.flightNo || stg.flight || undefined,
    flightTime: stg.flightTime || undefined,
    grossWeight: stg.grossWeight ?? undefined,
    cbm: stg.cbm ?? undefined,
    commodity: stg.commodity || undefined,
    nextAction: isDone ? "นำส่งสินค้าเรียบร้อย" : "ตรวจปล่อยสินค้า",
  };
}

/**
 * รวมข้อมูล Staging Record สองแถวที่มีเลขงานเดียวกัน (เช่น ข้อมูลจาก Sea FWD รวมกับข้อมูลจากใบขน)
 */
export function mergeStagingJobRows(prev: any, incoming: any) {
  const merged = { ...prev };

  // สองแถวชี้คนละงาน หรือแถวใดระบุไม่ได้ = ห้ามอัปเดต
  merged.isAmbiguous = Boolean(
    prev.isAmbiguous ||
      incoming.isAmbiguous ||
      (prev.targetId && incoming.targetId && prev.targetId !== incoming.targetId)
  );
  merged.targetId = prev.targetId || incoming.targetId;

  // 1. เลขที่ใบขน: คงเลขที่ใบขนที่ถูกต้องเสมอ (ไม่ทับด้วยค่าว่างหรือคำว่า NORMAL)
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

  if (!isInvalidDecl(incoming.declarationNo)) {
    merged.declarationNo = String(incoming.declarationNo).trim();
  }

  // 2. สถานะใบขน: ขยับไปข้างหน้าเท่านั้น (0109 -> 0209 -> 0309 -> 0409) ไม่ลดระดับ
  const rank = (s?: string | null) =>
    ["0109", "0209", "0309", "0409"].indexOf(s || "");
  if (rank(incoming.customsStatus) > rank(merged.customsStatus)) {
    merged.customsStatus = incoming.customsStatus;
  }

  // 3. สถานะงาน: ขยับไปข้างหน้าเท่านั้น (Booking -> Control -> Waiting -> Completed) ไม่ลดระดับย้อนหลัง
  if (
    incoming.status === "Completed" ||
    incoming.statusDetail === "Job Complete" ||
    merged.customsStatus === "0409"
  ) {
    merged.status = "Completed";
    merged.statusDetail = "Job Complete";
    merged.hasExplicitStatus = true;
  } else if (
    merged.status !== "Completed" &&
    incoming.hasExplicitStatus &&
    incoming.status
  ) {
    const curStage = stageOf(merged.status, merged.statusDetail, merged.statusRaw);
    const incStage = stageOf(incoming.status, incoming.statusDetail, incoming.statusRaw);
    if (curStage === incStage || isStageAdvance(curStage, incStage)) {
      merged.status = incoming.status;
      merged.statusDetail = incoming.statusDetail || merged.statusDetail;
      merged.hasExplicitStatus = true;
    }
  }

  // 4. ข้อมูลสายเรือ/เที่ยวบิน/ตู้สินค้า: เสริมข้อมูลที่ขาดหาย
  if (incoming.vessel) merged.vessel = incoming.vessel;
  if (incoming.feeder) merged.feeder = incoming.feeder;
  if (incoming.carrier && !merged.carrier) merged.carrier = incoming.carrier;
  if (incoming.flightNo || incoming.flight)
    merged.flightNo = incoming.flightNo || incoming.flight;
  if (incoming.flightTime && incoming.flightTime !== "00:00")
    merged.flightTime = incoming.flightTime;
  if (incoming.linerBooking) merged.linerBooking = incoming.linerBooking;
  if (incoming.hasBlColumn) merged.hasBlColumn = true;
  if (incoming.bl && incoming.bl !== "—") merged.bl = incoming.bl;
  if (incoming.mbl && incoming.mbl !== "—") merged.mbl = incoming.mbl;
  if (incoming.hbl && incoming.hbl !== "—") merged.hbl = incoming.hbl;
  if (incoming.invoiceNo && incoming.invoiceNo !== "—") merged.invoiceNo = incoming.invoiceNo;
  if (incoming.commodity) merged.commodity = incoming.commodity;
  if (incoming.containerType) merged.containerType = incoming.containerType;
  if (incoming.grossWeight !== null && incoming.grossWeight !== undefined) {
    merged.grossWeight = incoming.grossWeight;
  }
  if (incoming.cbm !== null && incoming.cbm !== undefined) {
    merged.cbm = incoming.cbm;
  }
  if (incoming.csName && incoming.csName !== "—") merged.csName = incoming.csName;
  if (
    incoming.customer &&
    incoming.customer !== "—" &&
    incoming.customer !== "ลูกค้าใหม่"
  ) {
    merged.customer = incoming.customer;
  }

  // 5. กำหนดการวันเวลา
  if (incoming.clearDate) merged.clearDate = incoming.clearDate;
  if (incoming.submitDate) merged.submitDate = incoming.submitDate;
  if (incoming.etd) merged.etd = incoming.etd;
  if (incoming.eta) merged.eta = incoming.eta;

  // 6. รวมสถานะการเปลี่ยนแปลง
  merged.isDateChanged = Boolean(merged.isDateChanged || incoming.isDateChanged);
  merged.isCustomsChanged = Boolean(
    merged.isCustomsChanged || incoming.isCustomsChanged
  );
  merged.isStatusChanged = Boolean(
    merged.isStatusChanged || incoming.isStatusChanged
  );
  merged.isChanged = Boolean(
    merged.isChanged ||
      incoming.isChanged ||
      merged.isDateChanged ||
      merged.isCustomsChanged ||
      merged.isStatusChanged
  );
  if (incoming.fileType === "customs") merged.fileType = "customs";

  const diffSet = new Set<string>();
  if (merged.dateChangeDiff)
    merged.dateChangeDiff
      .split(" • ")
      .forEach((d: string) => diffSet.add(d.trim()));
  if (incoming.dateChangeDiff)
    incoming.dateChangeDiff
      .split(" • ")
      .forEach((d: string) => diffSet.add(d.trim()));
  merged.dateChangeDiff = Array.from(diffSet).filter(Boolean).join(" • ");

  if (merged.actionType === "update" && merged.dateChangeDiff && !merged.isAmbiguous) {
    merged.validationNote = `🔄 อัปเดตข้อมูล: ${merged.dateChangeDiff} (อัปเดตทับงานเดิม ไม่เพิ่มแถว)`;
  }

  return merged;
}
