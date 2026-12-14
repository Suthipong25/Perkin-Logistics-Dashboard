/**
 * ADVANCE REPORT (ระบบ FWD) → AdvanceRecord + เปรียบเทียบกับข้อมูลเดิมก่อนบันทึก
 * กติกา: "เคลียร์แล้ว" = มี Clear No เท่านั้น (ไม่ดูสถานะงาน เพราะงานปิดแล้วแต่เงินยังไม่เคลียร์ได้)
 */
import type { AdvanceRecord } from "@/types/dashboard";

export const ADVANCE_OVERDUE_DAYS = 5;

const isBlank = (v?: string | null) => !v || ["", "-", "—"].includes(v.trim());

export const isAdvanceCleared = (r: Pick<AdvanceRecord, "clearNo">) => !isBlank(r.clearNo);

/** สถานะ + จำนวนวันค้าง ณ วันนี้ (เวลาไทย) */
export function withAdvanceState(r: AdvanceRecord, now = Date.now()): AdvanceRecord {
  if (isAdvanceCleared(r)) return { ...r, state: "cleared", ageDays: 0 };
  const today = new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const days = r.advDate ? Math.round((Date.parse(today) - Date.parse(r.advDate)) / 86400000) : 0;
  const ageDays = Math.max(0, days || 0);
  return { ...r, ageDays, state: ageDays > ADVANCE_OVERDUE_DAYS ? "overdue" : "pending" };
}

/** รายงานเก็บภาษาไทยเป็น TIS-620 ที่ถูกอ่านเป็น latin1 → แปลงกลับ ตัดอักขระขยะ รวมช่องว่าง */
const text = (v: unknown) =>
  String(v ?? "")
    .replace(/[¡-û]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xa0 + 0x0e00))
    .replace(/[\u0000-\u001f\u007f- ü-ÿ�]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const money = (v: unknown) => Math.round((Number(String(v ?? "").replace(/,/g, "")) || 0) * 100) / 100;

const isoDate = (v: unknown) => {
  if (v instanceof Date && !isNaN(v.getTime())) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(v);
  }
  const m = String(v ?? "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return "";
  const d = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  let y = parseInt(m[3], 10);
  if (y > 2400) y -= 543;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

export function parseAdvanceReport(rows: unknown[][]): AdvanceRecord[] {
  const headerIdx = rows.slice(0, 10).findIndex((r) => r.some((v) => text(v).toUpperCase() === "ADVANCE NO"));
  if (headerIdx < 0) throw new Error("ไม่ใช่ไฟล์ ADVANCE REPORT (ไม่พบหัวคอลัมน์ Advance No)");
  const header = rows[headerIdx].map((v) => text(v).toUpperCase());
  const col = (name: string) => {
    const i = header.indexOf(name.toUpperCase());
    if (i < 0) throw new Error(`ไม่พบคอลัมน์ ${name} ในไฟล์`);
    return i;
  };
  const c = {
    job: col("Job No"),
    join: col("Join No"),
    date: col("Date"),
    adv: col("Advance No"),
    obl: col("OB/L"),
    hbl: col("HB/L"),
    by: col("Advance By"),
    payTo: col("Pay To"),
    customer: col("Customer Name"),
    amount: col("Advance"),
    clear: col("Clear"),
    diff: col("DIFF"),
    clearNo: col("Clear No"),
    clearDate: col("Clear Date"),
    recPay: col("Rec/Pay Doc No (Clr.)"),
    status: col("Status"),
    batch: col("Batch Adv. No."),
    batchStatus: col("Batch Adv. Status"),
  };

  const out = new Map<string, AdvanceRecord>();
  let netTotal: number | null = null;
  for (const r of rows.slice(headerIdx + 1)) {
    if (r.some((v) => text(v).toUpperCase().startsWith("NET TOTAL"))) netTotal = money(r[c.amount]);
    if (!/^\d+$/.test(text(r[0]))) continue;
    const advNo = text(r[c.adv]);
    if (!advNo) continue;
    const status = text(r[c.status]);
    out.set(
      advNo,
      withAdvanceState({
        advNo,
        jobNo: text(r[c.job]),
        joinNo: text(r[c.join]).replace(/\s*\((SEA|AIR)\)\s*$/i, ""),
        obl: text(r[c.obl]),
        hbl: text(r[c.hbl]),
        customer: text(r[c.customer]),
        payTo: text(r[c.payTo]),
        branch: "HEAD OFFICE",
        advDate: isoDate(r[c.date]),
        amount: money(r[c.amount]),
        // 3 คอลัมน์ใบเสร็จ (บริษัท / ลูกค้า / ไม่มีใบเสร็จ) อยู่ถัดจาก Advance เสมอ
        companyReceipt: money(r[c.amount + 1]),
        customerReceipt: money(r[c.amount + 2]),
        noReceipt: money(r[c.amount + 3]),
        cleared: money(r[c.clear]),
        diff: money(r[c.diff]),
        clearNo: text(r[c.clearNo]),
        clearDate: isoDate(r[c.clearDate]),
        recPayDocNo: text(r[c.recPay]),
        statusRaw: status,
        batchAdvNo: text(r[c.batch]),
        batchAdvStatus: text(r[c.batchStatus]),
        shipping: text(r[c.by]),
        ageDays: 0,
        state: "pending",
        note: status,
      })
    );
  }

  const records = Array.from(out.values());
  if (records.length === 0) throw new Error("ไม่พบรายการเงินทดรองจ่ายในไฟล์");
  const sum = records.reduce((s, r) => s + r.amount, 0);
  if (netTotal !== null && Math.abs(sum - netTotal) > 0.05) {
    throw new Error(`ยอดรวมที่อ่านได้ (${sum.toFixed(2)}) ไม่ตรงกับ Net Total ในไฟล์ (${netTotal.toFixed(2)})`);
  }
  return records;
}

const COMPARE: (keyof AdvanceRecord)[] = [
  "jobNo", "joinNo", "obl", "hbl", "customer", "payTo", "advDate", "amount", "companyReceipt", "customerReceipt",
  "noReceipt", "cleared", "diff", "clearNo", "clearDate", "recPayDocNo", "statusRaw", "batchAdvNo", "batchAdvStatus",
];

export interface AdvanceImportPlan {
  newUncleared: AdvanceRecord[];
  newCleared: AdvanceRecord[];
  /** เดิมยังไม่เคลียร์ → ไฟล์นี้มี Clear No แล้ว */
  movedToCleared: AdvanceRecord[];
  updated: AdvanceRecord[];
  /** ในระบบเคลียร์แล้ว แต่ไฟล์ไม่มี Clear No (น่าจะเป็นไฟล์เก่า) — ไม่แก้ */
  skippedOlder: AdvanceRecord[];
  unchanged: number;
}

export function planAdvanceImport(existing: AdvanceRecord[], incoming: AdvanceRecord[]): AdvanceImportPlan {
  const byNo = new Map(existing.map((r) => [r.advNo, r]));
  const plan: AdvanceImportPlan = {
    newUncleared: [],
    newCleared: [],
    movedToCleared: [],
    updated: [],
    skippedOlder: [],
    unchanged: 0,
  };
  for (const r of incoming) {
    const old = byNo.get(r.advNo);
    const cleared = isAdvanceCleared(r);
    if (!old) (cleared ? plan.newCleared : plan.newUncleared).push(r);
    else if (isAdvanceCleared(old) && !cleared) plan.skippedOlder.push(r);
    else if (!isAdvanceCleared(old) && cleared) plan.movedToCleared.push(r);
    else if (COMPARE.some((k) => String(old[k] ?? "") !== String(r[k] ?? ""))) plan.updated.push(r);
    else plan.unchanged++;
  }
  return plan;
}

export const advancesToSave = (p: AdvanceImportPlan) => [
  ...p.newUncleared,
  ...p.newCleared,
  ...p.movedToCleared,
  ...p.updated,
];
