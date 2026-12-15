import type { TransportRecord } from "@/types/dashboard";
import { todayBangkok } from "@/domain/time";

/*
 * Transport นับจากตารางเที่ยวรถ (เลข TS) ไม่ใช่ตารางงาน
 * งานในตารางงานที่บริการเป็น "Transport" เป็นสำเนาของเที่ยวรถจากไฟล์ Booking Report จึงไม่นับซ้ำ
 */
/** เดือนของเที่ยวรถตามเลข TS (TS26MMxxxx) แบบเดียวกับรายงาน Job Submitted Summary */
export function tripMonth(t: TransportRecord): string | null {
  const m = String(t.tripNo || t.transportNo || "").trim().toUpperCase().match(/^TS(\d{2})(\d{2})/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `20${m[1]}-${m[2]}`;
  const d = String(t.deliverDate || t.deliver || t.pickupDate || "");
  return /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : null;
}

/** วันที่ปฏิบัติงานของเที่ยวรถ (วันส่งมอบ ถ้าไม่มีใช้วันรับตู้) */
export const tripDay = (t: TransportRecord) => String(t.deliverDate || t.deliver || t.pickupDate || "");

export type TransportStatus = "Booking" | "Control" | "Complete" | "Cancelled";

/** วันส่งที่ใช้ตัดสถานะ: Delivery Request Date → Delivery Actually Date → วันส่งเดิม */
export function transportDeliveryDate(t: TransportRecord): string {
  const d = t.deliveryRequestDate || t.deliveryActualDate || t.deliverDate || t.deliver || "";
  return /^\d{4}-\d{2}-\d{2}/.test(String(d)) ? String(d).slice(0, 10) : "";
}

/** มีเลขใบแจ้งหนี้ (INV / IV) แล้วหรือยัง */
export function hasTransportInvoice(t: TransportRecord): boolean {
  return /\b(INV|IV)/i.test(String(t.invoiceNo || ""));
}

/**
 * สถานะงานขนส่ง:
 *  - Cancelled = ยกเลิก (บันทึกไว้ในสถานะเดิม) — มาก่อนทุกกฎ
 *  - มีสถานะ ERP (จาก PDF สรุปงานแผนก TRUCK) → ใช้ตามนั้น: Complete / Booking / อื่น ๆ = Control
 *  ไม่มีสถานะ ERP:
 *  - Complete  = ออกใบแจ้งหนี้แล้ว (มี INV / IV)
 *  - Booking   = ยังไม่ถึงวันส่ง (หรือยังไม่มีวันส่ง)
 *  - Control   = ถึงวันส่งแล้ว แต่ยังไม่ออกใบแจ้งหนี้
 */
export function transportStatus(t: TransportRecord, today: string = todayBangkok()): TransportStatus {
  const s = String(t.status || "");
  if (s.includes("ยกเลิก") || /cancel/i.test(s)) return "Cancelled";
  const erp = String(t.erpStatus || "").toLowerCase();
  if (erp) {
    if (erp.includes("complete")) return "Complete";
    if (erp.includes("booking")) return "Booking";
    return "Control";
  }
  if (hasTransportInvoice(t)) return "Complete";
  const d = transportDeliveryDate(t);
  if (!d || today < d) return "Booking";
  return "Control";
}

/** สถานะเที่ยวรถเทียบกับสถานะงาน (Overview): Complete = Completed, Booking/Control = Control */
export function tripStage(t: TransportRecord): "Control" | "Completed" | "Cancelled" {
  const s = transportStatus(t);
  if (s === "Complete") return "Completed";
  if (s === "Cancelled") return "Cancelled";
  return "Control";
}
