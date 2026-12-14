/**
 * สถานะงาน (Booking → Control → Waiting → Complete) และขั้นตอนพิธีการที่เหลือ
 */
import type { JobRecord } from "@/types/dashboard";

export type JobStage = "Booking" | "Control" | "Waiting" | "Completed" | "Cancelled";

/**
 * จำแนกสถานะงานตามลำดับ FWD System (Single Source of Truth)
 * Flow: Job Booking Request > Job Control > Job Waiting > Job Complete
 */
export function classifyJob(job: JobRecord): JobStage {
  const st = job.status || "";
  const std = job.statusDetail || "";
  const raw = job.statusRaw || "";
  if (st === "Completed" || std.includes("Complete") || raw.includes("Complete")) {
    return "Completed";
  }
  if (st === "Cancelled" || std.includes("Cancel") || raw.includes("Cancel")) {
    return "Cancelled";
  }
  if (
    st === "Booking" ||
    std.includes("Booking") ||
    std.includes("Request") ||
    raw.includes("Booking") ||
    raw.includes("Request")
  ) {
    return "Booking";
  }
  if (std.includes("Wait") || raw.includes("Wait")) {
    return "Waiting";
  }
  return "Control";
}

/** ลำดับขั้นสถานะงาน (Booking → Control → Waiting → Complete) */
const STAGE_RANK: Record<JobStage, number> = { Booking: 0, Control: 1, Waiting: 2, Completed: 3, Cancelled: -1 };

/**
 * อนุญาตเปลี่ยนสถานะเมื่อเดินหน้าเท่านั้น (กันไฟล์เก่าดึงงานที่ไปไกลแล้วกลับเป็น Job Control)
 * การยกเลิก/ยกเลิกการยกเลิกงาน (Cancelled) ยอมรับเสมอเพราะไฟล์ต้องระบุชัด
 */
export function isStageAdvance(from: JobStage, to: JobStage): boolean {
  if (from === to) return false;
  if (from === "Cancelled" || to === "Cancelled") return true;
  return STAGE_RANK[to] > STAGE_RANK[from];
}

/**
 * ตรวจสอบว่างานยังอยู่ระหว่างดำเนินงานหรือไม่ (สถานะไม่ใช่ Completed หรือ Cancelled)
 */
export function isOpen(job: JobRecord): boolean {
  const stage = classifyJob(job);
  return stage !== "Completed" && stage !== "Cancelled";
}

/**
 * คำนวณขั้นตอนถัดไปที่ต้องทำ (Next Action) จาก Milestone ศุลกากร 5 ขั้นตอน
 * รองรับการอนุมานย้อนกลับ: หากมีเลขที่ใบขนหรือยิงใบขนแล้ว ย่อมผ่านขั้นออก Draft แล้วเสมอ
 */
export function computeNextAction(job: JobRecord): string | null {
  if (!isOpen(job)) return null;
  const cSt = job.customsStatus || job.updateStatus || "";
  const isCleared = Boolean(job.cleared || cSt === "0409");
  const isDoDone = Boolean(job.doReleased || isCleared);
  const isFiled = Boolean(job.customsFiled || job.declarationNo || ["0209", "0309", "0409"].includes(cSt) || isDoDone);
  const isDrafted = Boolean(job.draftCustoms || cSt === "0109" || isFiled);

  if (!isDrafted) return "รอออก Draft ใบขน";
  if (!isFiled) return "รอยิงใบขนจริง";
  if (!isDoDone) return "รอแลก DO";
  if (!isCleared) return "รอ Clear & Pickup";
  if (!job.advanceDoc) return "รอเอกสารเบิกเงิน";
  return "ติดตามปิดชุดงาน";
}

export interface StageChange {
  key: string;
  prev: JobStage | null;
  next: JobStage;
  source: string;
}

export function stageOf(status?: string | null, statusDetail?: string | null, statusRaw?: string | null): JobStage {
  return classifyJob({
    status: status || "",
    statusDetail: statusDetail || "",
    statusRaw: statusRaw || "",
  } as JobRecord);
}

/** เทียบสถานะเดิม (จากฐานข้อมูล) กับสถานะใหม่ คืนเฉพาะรายการที่เปลี่ยนหรือเป็นงานใหม่ */
export function diffStages(
  before: Map<string, JobStage>,
  after: Array<{ key: string; stage: JobStage }>,
  source: string
): StageChange[] {
  const out: StageChange[] = [];
  for (const { key, stage } of after) {
    const prev = before.get(key) ?? null;
    if (prev !== stage) out.push({ key, prev, next: stage, source });
  }
  return out;
}

/**
 * งาน SH… ที่ยังไม่มีความคืบหน้าของตัวเอง (สถานะ default = Job Control) แต่งาน Join ยังเป็น Booking Request
 * ในรายงานใดรายงานหนึ่ง (BOOKING LIST REPORT ของชิปปิ้ง หรือ Freight) → แสดงเป็น Job Booking Request
 * `sources` = งานในทะเบียน (รวมแถว SI… จากรายงาน Booking ที่ถูกตัดออกจากทะเบียน) — ถ้ามีแถวใดของเลขนั้นเลยขั้น Booking แล้ว จะไม่ยืม
 * `fallback` = งาน Freight ใช้เมื่อไม่มีแถวของเลขนั้นใน `sources`
 */
export function withJoinBookingStatus(jobs: JobRecord[], sources: JobRecord[] = jobs, fallback: JobRecord[] = []): JobRecord[] {
  const booking = new Map<string, JobRecord>();
  const advanced = new Set<string>();
  const seen = new Set<string>();
  const scan = (list: JobRecord[], isFallback: boolean) => {
    for (const s of list) {
      const k = String(s.jobNo || "").trim().toUpperCase();
      if (!k || s.service === "Transport" || (isFallback && seen.has(k))) continue;
      if (!isFallback) seen.add(k);
      const stage = classifyJob(s);
      if (stage === "Booking") { if (!booking.has(k)) booking.set(k, s); }
      else if (stage !== "Cancelled") advanced.add(k);
    }
  };
  scan(sources, false);
  scan(fallback, true);
  advanced.forEach((k) => booking.delete(k));
  if (!booking.size) return jobs;
  return jobs.map((j) => {
    if (!j.joinNo || j.service === "Transport") return j;
    const src = booking.get(j.joinNo.trim().toUpperCase());
    if (!src || classifyJob(j) !== "Control" || hasOwnProgress(j)) return j;
    return { ...j, status: "Booking", statusDetail: "Job Booking Request", statusRaw: src.statusRaw || "Job Booking Request" };
  });
}

/** งานมีหลักฐานความคืบหน้าของตัวเองหรือไม่ (ใบขน / ร่างใบขน / ปล่อยของ / เลขใบขน / สถานะศุลกากร) */
function hasOwnProgress(j: JobRecord): boolean {
  const r = j as JobRecord & { customsStatus?: string | null; updateStatus?: string | null; declarationNo?: string | null };
  return Boolean(
    j.draftCustoms || j.customsFiled || j.doReleased || j.cleared ||
    r.customsStatus || r.updateStatus || r.declarationNo,
  );
}
