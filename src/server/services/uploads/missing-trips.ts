/**
 * เที่ยวรถที่มีในระบบแต่ไม่อยู่ในไฟล์ที่อัปโหลด (ให้ผู้ใช้ตรวจเท่านั้น ไม่ลบอัตโนมัติ)
 *
 * ตรวจเฉพาะเดือน (จากเลข TSyymm) ที่ช่วงวันที่ของรายงานครอบคลุมทั้งเดือน — รายงานบางช่วง
 * (เช่นรายสัปดาห์) จึงไม่ตรวจเดือนที่ครอบคลุมไม่ครบ เพื่อไม่ให้แจ้งเตือนผิด และข้ามเที่ยวที่ยกเลิกแล้ว
 */
import type { TransportRecord } from "@/types/dashboard";
import { tripStage } from "@/domain/transport/trip-status";
import { tripKeyOf, type StagedTrip } from "./stage-trip";

export interface MissingTrip {
  tripNo: string;
  jobNo: string | null;
  customer: string;
  status: string;
  deliverDate: string | null;
  hint: string;
}

const tsMonth = (key: string) => {
  const m = key.match(/^TS(\d{2})(\d{2})/);
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? `20${m[1]}-${m[2]}` : null;
};

export function findMissingTrips(
  existingTransport: TransportRecord[],
  existingKeys: Set<string>,
  stagedTrips: Map<string, StagedTrip>
): MissingTrip[] {
  if (stagedTrips.size === 0) return [];

  let rangeFrom = "";
  let rangeTo = "";
  const widen = (from?: string | null, to?: string | null) => {
    if (from && (!rangeFrom || from < rangeFrom)) rangeFrom = from;
    if (to && (!rangeTo || to > rangeTo)) rangeTo = to;
  };
  const newTripsByJob = new Map<string, string[]>();
  stagedTrips.forEach((t, key) => {
    // ช่วงจากหัวรายงาน ถ้าไม่มีใช้วันจองต่ำสุด–สูงสุดในไฟล์
    if (t.reportFrom && t.reportTo) widen(t.reportFrom, t.reportTo);
    else widen(t.bookingDate, t.bookingDate);
    const jn = String(t.jobNo || "").trim().toUpperCase();
    if (jn && !existingKeys.has(key)) newTripsByJob.set(jn, [...(newTripsByJob.get(jn) || []), key]);
  });

  const monthFullyCovered = (ym: string) => {
    if (!rangeFrom || !rangeTo) return false;
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return rangeFrom <= `${ym}-01` && rangeTo >= `${ym}-${String(lastDay).padStart(2, "0")}`;
  };

  return existingTransport
    .map((t: any) => ({ t, key: tripKeyOf(t) }))
    .filter(({ t, key }) => {
      if (!key || stagedTrips.has(key)) return false;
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
    .sort((a, b) => a.tripNo.localeCompare(b.tripNo));
}
