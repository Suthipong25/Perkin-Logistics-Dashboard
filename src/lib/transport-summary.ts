/**
 * สถานะเที่ยวรถ (TS) จาก JOB SUBMITTED SUMMARY แผนก TRUCK (.pdf)
 * สถานะใน ERP ใช้ตัดสินสถานะเที่ยวรถก่อนกฎเลข INV / วันส่ง (ดู transportStatus)
 */
import type { TransportRecord } from "@/types/dashboard";
import { transportStatus, type TransportStatus } from "@/domain/transport/trip-status";

/** บรรทัดงาน: "1 TS26010003 Job Complete 0.00 ลูกค้า ... 357" → เลข TS → สถานะ (ว่างได้) */
export function parseTruckSummaryText(text: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /^\s*\d+\s+(TS\d{8})\s+(Job(?:\s+[A-Za-z]+)+?)?\s*[\d,]+\.\d{2}\s/;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(re);
    if (m) map.set(m[1], (m[2] ?? "").replace(/\s+/g, " "));
  }
  return map;
}

const tripKey = (t: TransportRecord) => String(t.tripNo || t.transportNo || "").trim().toUpperCase();

export interface TripStatusChange {
  tripNo: string;
  customer: string;
  from: TransportStatus;
  to: TransportStatus;
}

/**
 * เทียบสถานะ ERP จาก PDF กับเที่ยวรถที่มีอยู่
 * - updates: เที่ยวที่สถานะ ERP ต่างจากที่บันทึกไว้ (ส่งไปบันทึกเฉพาะเลข TS + สถานะ ERP)
 * - changes: เที่ยวที่สถานะบน Dashboard จะเปลี่ยน (ใช้แสดงให้ตรวจก่อนบันทึก)
 * สถานะว่างใน PDF ไม่ทับค่าเดิม · เลข TS ที่ไม่มีในระบบไม่เพิ่มเที่ยวใหม่
 */
export function diffTripErpStatus(
  trips: TransportRecord[],
  summary: Map<string, string>,
  today?: string,
): { updates: { tripNo: string; transportNo: string; erpStatus: string }[]; changes: TripStatusChange[]; unknown: number } {
  const updates: { tripNo: string; transportNo: string; erpStatus: string }[] = [];
  const changes: TripStatusChange[] = [];
  let matched = 0;
  for (const t of trips) {
    const key = tripKey(t);
    const erp = summary.get(key);
    if (erp === undefined) continue;
    matched++;
    if (!erp || erp === (t.erpStatus || "")) continue;
    updates.push({ tripNo: key, transportNo: key, erpStatus: erp });
    const from = transportStatus(t, today);
    const to = transportStatus({ ...t, erpStatus: erp }, today);
    if (from !== to) changes.push({ tripNo: key, customer: t.customer || "", from, to });
  }
  return { updates, changes, unknown: summary.size - matched };
}
