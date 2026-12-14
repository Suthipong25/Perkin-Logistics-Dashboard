/**
 * เทียบเที่ยวรถจากไฟล์กับเที่ยวที่มีในระบบ แล้วติดป้ายว่าใหม่/เปลี่ยน/ตรงกัน (pure function)
 */

export type StagedTrip = Record<string, any>;

export const tripKeyOf = (t: { tripNo?: unknown; transportNo?: unknown }) =>
  String(t.tripNo || t.transportNo || "").trim().toUpperCase();

const normDate = (d: any) => (d ? String(d).trim().slice(0, 10) : "");

/** ฟิลด์จากรายงาน Performance: ข้อมูลใหม่ที่ไม่ว่างและต่างจากเดิม ให้นับเป็นการอัปเดต */
const PERF_FIELDS: [string, string][] = [
  ["joinNo", "Join No"],
  ["deliveryBy", "Delivery By"],
  ["deliveryActualDate", "ส่งจริง"],
  ["invoiceNo", "Inv No"],
];

/** null = แถวไม่มีเลขเที่ยว (ข้าม) */
export function stageTrip(
  t: any,
  existingTrip: any | undefined,
  isKnownJobNo: (key: string) => boolean
): { key: string; trip: StagedTrip; actionable: boolean } | null {
  const key = tripKeyOf(t);
  if (!key) return null;
  const exists = Boolean(existingTrip);

  const incDeliver = normDate(t.deliver || t.deliverDate);
  const exDeliver = normDate(existingTrip?.deliver || existingTrip?.deliverDate);
  const incPickup = normDate(t.pickupDate);
  const exPickup = normDate(existingTrip?.pickupDate);

  const diffs: string[] = [];
  if (incDeliver && incDeliver !== exDeliver) diffs.push(`ส่งมอบ: ${exDeliver || "-"} ➔ ${incDeliver}`);
  if (incPickup && incPickup !== exPickup) diffs.push(`รับตู้: ${exPickup || "-"} ➔ ${incPickup}`);

  const exDriver = String(existingTrip?.driverName || existingTrip?.driver || existingTrip?.driver_name || "").trim();
  const incDriver = String(t.driverName || t.driver || "").trim();
  const isDriverChanged = Boolean(exists && incDriver && incDriver !== exDriver);
  if (isDriverChanged) diffs.push(`คนขับ: ${exDriver || "-"} ➔ ${incDriver}`);

  const exPlate = String(existingTrip?.plateNo || existingTrip?.plate_no || "").trim();
  const incPlate = String(t.plateNo || "").trim();
  const isPlateChanged = Boolean(exists && incPlate && incPlate !== exPlate);
  if (isPlateChanged) diffs.push(`ทะเบียน: ${exPlate || "-"} ➔ ${incPlate}`);

  for (const [f, label] of PERF_FIELDS) {
    const inc = String(t[f] || "").trim();
    const ex = String(existingTrip?.[f] || "").trim();
    if (exists && inc && inc !== ex) diffs.push(`${label}: ${ex || "-"} ➔ ${inc}`);
  }

  const isDateChanged = exists && diffs.length > 0;
  const linkedJob = String(t.jobNo || "").trim().toUpperCase();
  const hasLinkedJob = Boolean(linkedJob && isKnownJobNo(linkedJob));

  return {
    key,
    actionable: !exists || isDateChanged,
    trip: {
      ...t,
      id: `trans-${key}`,
      actionType: exists ? "update" : "new",
      isNew: !exists,
      isDateChanged,
      isDriverChanged,
      isPlateChanged,
      oldDeliverDate: exDeliver || null,
      dateChangeDiff: diffs.join(" • "),
      hasLinkedJob,
      validationStatus: "valid",
      validationNote: !exists
        ? hasLinkedJob
          ? `เที่ยวรถใหม่ • ผูกกับ Job ${linkedJob}`
          : "เที่ยวรถใหม่ • ขนส่งทั่วไป"
        : isDateChanged
        ? `🔄 อัปเดตข้อมูล: ${diffs.join(" • ")}`
        : "⚪ เที่ยวเดิมในระบบ (ข้อมูลตรงกัน)",
    },
  };
}
