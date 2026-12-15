/**
 * นำเข้าสถานะงาน Freight จาก JOB SUBMITTED SUMMARY (.pdf) และบันทึกชุดข้อมูล Freight
 * ใช้จากหน้า "นำเข้าและประมวลผลไฟล์" (ทำงานบนเบราว์เซอร์ — อ่าน PDF ด้วย pdfjs)
 */
import { applyJobSummary, parseJobSummaryText, type FreightDataset, type FreightRecord } from "@/lib/freight-parser";
import { readPdfText } from "@/lib/pdf-text";

export const isPdfFile = (f: File) => /\.pdf$/i.test(f.name);

/** อ่าน PDF ทีละไฟล์แล้วนำสถานะเข้างานที่มีอยู่ — ไฟล์ที่ไม่ใช่สรุปงาน Freight จะถูกข้ามพร้อมหมายเหตุ */
export async function applyJobSummaryPdfs(
  files: File[],
  records: FreightRecord[],
): Promise<{ records: FreightRecord[]; notes: string[]; names: string[]; changed: number }> {
  let next = records;
  let changed = 0;
  const notes: string[] = [];
  const names: string[] = [];
  for (const file of files) {
    const summary = parseJobSummaryText(await readPdfText(await file.arrayBuffer()));
    if (summary.size === 0) {
      notes.push(`${file.name}: ไม่พบงาน Freight (ต้องเป็น JOB SUBMITTED SUMMARY แผนก AIR หรือ SEA)`);
      continue;
    }
    const res = applyJobSummary(next, summary);
    next = res.records;
    changed += res.changed;
    names.push(file.name);
    notes.push(
      `${file.name}: สถานะ ${res.matched} งาน (เปลี่ยน ${res.changed})` +
        (res.unknown ? ` · ไม่พบในรายการ Freight ${res.unknown} งาน` : ""),
    );
  }
  return { records: next, notes, names, changed };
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
