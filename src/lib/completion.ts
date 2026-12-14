/**
 * @deprecated ย้ายไป @/domain/jobs/completion และ @/domain/time แล้ว (re-export ไว้ให้ component เดิม)
 * ไฟล์นี้เหลือเฉพาะฟังก์ชัน format วันที่สำหรับแสดงผล
 */
export { isShipmentJob, buildCompletedLog, completedDateOf, type StageLogItem, type CompletedInfo } from "@/domain/jobs/completion";
export { todayBangkok, shiftDay } from "@/domain/time";

const TH_MONTH_SHORT = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const TH_MONTH_FULL = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

/** "11 ธ.ค." */
export function fmtDayShort(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${d} ${TH_MONTH_SHORT[m - 1] || ""}`;
}

/** "ธันวาคม 2026" จาก YYYY-MM */
export function fmtMonthFull(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${TH_MONTH_FULL[m - 1] || ""} ${y}`;
}
