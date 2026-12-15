/**
 * นำเข้าสถานะงาน Freight จาก JOB SUBMITTED SUMMARY (.pdf) และบันทึกชุดข้อมูล Freight
 * ใช้จากหน้า "นำเข้าและประมวลผลไฟล์" (ทำงานบนเบราว์เซอร์ — อ่าน PDF ด้วย pdfjs)
 */
import {
  applyJobSummary,
  parseJobSummaryText,
  type FreightDataset,
  type FreightRecord,
  type JobSummaryRow,
} from "@/lib/freight-parser";
import { readPdfText } from "@/lib/pdf-text";
import { parseTruckSummaryText } from "@/lib/transport-summary";

export const isPdfFile = (f: File) => /\.pdf$/i.test(f.name);

/**
 * อ่าน PDF ทีละไฟล์ แล้วนำสถานะเข้างาน Freight ที่มีอยู่ และเก็บสถานะเที่ยวรถ (TS) จากแผนก TRUCK ไว้ใน truck
 * ไฟล์ที่ไม่ใช่สรุปงาน AIR / SEA / TRUCK จะถูกข้ามพร้อมหมายเหตุ
 */
export async function applyJobSummaryPdfs(
  files: File[],
  records: FreightRecord[],
): Promise<{
  records: FreightRecord[];
  notes: string[];
  names: string[];
  changed: number;
  summaries: Map<string, JobSummaryRow>[];
  truck: Map<string, string>;
}> {
  let next = records;
  let changed = 0;
  const notes: string[] = [];
  const names: string[] = [];
  const summaries: Map<string, JobSummaryRow>[] = [];
  const truck = new Map<string, string>();
  for (const file of files) {
    const text = await readPdfText(await file.arrayBuffer());
    const summary = parseJobSummaryText(text);
    const trips = parseTruckSummaryText(text);
    if (summary.size === 0 && trips.size === 0) {
      notes.push(`${file.name}: ไม่พบงาน (ต้องเป็น JOB SUBMITTED SUMMARY แผนก AIR, SEA หรือ TRUCK)`);
      continue;
    }
    names.push(file.name);
    trips.forEach((status, tripNo) => truck.set(tripNo, status));
    if (trips.size > 0) notes.push(`${file.name}: เที่ยวรถ ${trips.size} เที่ยว`);
    if (summary.size === 0) continue;
    summaries.push(summary);
    const res = applyJobSummary(next, summary);
    next = res.records;
    changed += res.changed;
    notes.push(
      `${file.name}: สถานะ ${res.matched} งาน (เปลี่ยน ${res.changed})` +
        (res.unknown ? ` · ไม่พบในรายการ Freight ${res.unknown} งาน` : ""),
    );
  }
  return { records: next, notes, names, changed, summaries, truck };
}

export interface FreightStatusChange {
  jobNo: string;
  mode: FreightRecord["mode"];
  customer: string;
  from: string;
  to: string;
}

/** งานที่สถานะเปลี่ยนระหว่างชุดเดิมกับชุดใหม่ (จับคู่ด้วยเลขงาน) — ใช้แสดงให้ตรวจก่อนบันทึก */
export function diffFreightStatus(before: FreightRecord[], after: FreightRecord[]): FreightStatusChange[] {
  const old = new Map(before.map((r) => [r.jobNo, r.status]));
  return after
    .filter((r) => old.has(r.jobNo) && (old.get(r.jobNo) || "") !== (r.status || ""))
    .map((r) => ({ jobNo: r.jobNo, mode: r.mode, customer: r.customer, from: old.get(r.jobNo) || "", to: r.status || "" }));
}

/** บันทึกชุดข้อมูล Freight ทั้งชุดผ่าน /api/freight */
export async function saveFreightDataset(
  records: FreightRecord[],
  sources: string[],
): Promise<{ ok: boolean; dataset: FreightDataset; error?: string }> {
  const res = await fetch("/api/freight", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ records, sources }),
  });
  const json = await res.json().catch(() => ({}));
  return {
    ok: res.ok && Boolean(json.ok),
    dataset: { records, sources, generatedAt: json.generatedAt || new Date().toISOString() },
    error: json.error || (res.ok ? undefined : res.statusText),
  };
}

/**
 * บันทึกสถานะจาก PDF ลงข้อมูล Freight "ล่าสุดในฐานข้อมูล" ไม่ใช่ชุดที่โหลดไว้ในเบราว์เซอร์
 * /api/freight บันทึกแบบแทนทั้งชุด (งานที่ไม่อยู่ในชุดจะถูกลบ) — ถ้าส่งชุดเก่าที่เปิดค้างไว้
 * งานที่คนอื่นเพิ่งนำเข้าระหว่างนั้นจะหายไป จึงต้องดึงชุดล่าสุดมาก่อนแล้วค่อยใส่สถานะ
 */
export async function saveJobSummariesToLatest(
  summaries: Map<string, JobSummaryRow>[],
  fileNames: string[],
): Promise<{ ok: boolean; dataset?: FreightDataset; error?: string }> {
  const res = await fetch("/api/freight", { cache: "no-store" });
  const latest = await res.json().catch(() => ({}));
  if (!res.ok || !latest.ok || !Array.isArray(latest.records)) {
    return { ok: false, error: latest.error || "ดึงข้อมูล Freight ล่าสุดไม่สำเร็จ ยังไม่ได้บันทึก" };
  }
  let records: FreightRecord[] = latest.records;
  for (const summary of summaries) records = applyJobSummary(records, summary).records;
  const sources = Array.from(new Set([...(latest.sources ?? []), ...fileNames]));
  return saveFreightDataset(records, sources);
}
