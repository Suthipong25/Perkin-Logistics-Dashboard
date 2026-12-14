/**
 * วันที่อ้างอิงของงาน: เดือนของงาน, กำหนดส่ง (ETD/ETA), จำนวนวันที่เปิดค้าง
 */
import type { JobRecord } from "@/types/dashboard";
import { isValidIso } from "@/domain/time";

/** งานขาออกหรือไม่ (ดูจากบริการ หรือ prefix ของเลขงาน) */
export function isExportJob(job: JobRecord): boolean {
  return (job.service || "").includes("Export") || /^(SH)?(SE|AE)/i.test(job.jobNo || "");
}

/**
 * งานที่ไม่มี ETA/ETD ของตัวเอง → ยืมจากงาน Join (เช่น SH… Join SI…)
 * `sources` = งานทั้งหมดที่ใช้ค้นหาเลข Join (รวมงาน Freight) เพื่อให้ทุกหน้านับงานเลยกำหนดตรงกัน
 */
export function withJoinDeadlines(jobs: JobRecord[], sources: JobRecord[] = jobs): JobRecord[] {
  const byNo = new Map<string, JobRecord>();
  for (const j of sources) if (j.jobNo && j.service !== "Transport") byNo.set(j.jobNo.trim().toUpperCase(), j);
  return jobs.map((j) => {
    if (!j.joinNo || j.service === "Transport") return j;
    const exp = isExportJob(j);
    if (exp ? isValidIso(j.etd) : isValidIso(j.eta)) return j;
    const src = byNo.get(j.joinNo.trim().toUpperCase());
    if (!src) return j;
    return exp ? { ...j, etd: src.etd || j.etd } : { ...j, eta: src.eta || j.eta };
  });
}

const SHEET_MONTH_MAP: Record<string, string> = {
  Jan: "2026-01", Feb: "2026-02", Mar: "2026-03", Apr: "2026-04",
  May: "2026-05", Jun: "2026-06", July: "2026-07", Aug: "2026-08",
  Sep: "2026-09", Oct: "2026-10", Nov: "2026-11", Dec: "2026-12",
};

/**
 * สกัดเดือนของงาน (YYYY-MM) เพื่อใช้กรองข้อมูล
 * ลำดับการตรวจสอบ:
 * 1. ฟิลด์ job.month (ถ้ามี)
 * 2. ฟิลด์ job.etd
 * 3. ฟิลด์ job.jobDate
 * 4. รูปแบบ Job No (เช่น SI2610xxx -> เดือน 10 ปี 2026)
 */
export function getJobMonth(job: JobRecord): string | null {
  if (job.month && /^\d{4}-\d{2}/.test(job.month)) return job.month.slice(0, 7);
  const isExp = isExportJob(job);
  const primaryDate = isExp ? (job.etd || job.eta) : (job.eta || job.etd);
  if (primaryDate && /^\d{4}-\d{2}/.test(primaryDate)) return primaryDate.slice(0, 7);
  if (job.jobDate && /^\d{4}-\d{2}/.test(job.jobDate)) return job.jobDate.slice(0, 7);
  if (job.sourceSheet && SHEET_MONTH_MAP[job.sourceSheet]) return SHEET_MONTH_MAP[job.sourceSheet];
  const m = (job.jobNo || "").match(/^[A-Za-z]+(\d{2})(\d{2})/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) {
    return `20${m[1]}-${m[2]}`;
  }
  return null;
}

/**
 * คำนวณจำนวนวันที่เปิดงานมาแล้ว เทียบกับกำหนดส่งมอบจริง (ณ วันที่ปัจจุบันแบบไดนามิก)
 * - งานขาเข้า (Import): ยึดตาม ETA (วันเรือ/เครื่องบินถึงไทย) หากมีข้อมูล เพื่อไม่ให้เกิด false overdue ระหว่างที่เรือยังเดินทางอยู่กลางทะเล
 * - งานขาออก (Export): ยึดตาม ETD (วันเรือ/เครื่องบินตัดรอบออกจากไทย)
 */
export function jobDeadline(job: JobRecord): { date: string | null; label: "ETD" | "ETA" | "เปิดงาน" } {
  if (isExportJob(job)) {
    if (isValidIso(job.etd)) return { date: job.etd!, label: "ETD" };
  } else if (isValidIso(job.eta)) {
    return { date: job.eta!, label: "ETA" };
  }
  return { date: isValidIso(job.jobDate) ? job.jobDate! : null, label: "เปิดงาน" };
}

export function daysOpen(job: JobRecord): number | null {
  // Export ใช้ ETD, Import ใช้ ETA (ไม่มีจึงใช้วันเปิดงาน)
  const targetDateStr = jobDeadline(job).date;
  if (!isValidIso(targetDateStr)) return null;

  // Sanity Guard: ป้องกันวันค้างเทียม (False Overdue) จากวันที่สลับฟอร์แมต
  // งานที่เปิดในเดือน M (เช่น 2610 = ต.ค.) จะไม่มีเหตุการณ์เกินกำหนดตั้งแต่ต้นปี (ม.ค.-ก.ค.)
  const m = (job.jobNo || "").match(/^[A-Za-z]+(\d{2})(\d{2})/);
  if (m) {
    const jobYear = 2000 + Number(m[1]);
    const jobMonth = Number(m[2]);
    const [targetY, targetM] = targetDateStr.slice(0, 7).split("-").map(Number);
    if (targetY === jobYear && targetM < jobMonth - 1) {
      return null;
    }
  }

  const targetTime = new Date(`${targetDateStr!.slice(0, 10)}T00:00:00+07:00`).getTime();
  if (isNaN(targetTime)) return null;
  const nowBkk = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const today = new Date(`${nowBkk}T00:00:00+07:00`).getTime();
  return Math.floor((today - targetTime) / 86400000);
}
