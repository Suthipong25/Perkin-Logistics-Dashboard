/**
 * SOA (Statement of Account) — Overseas agents AR & AP
 * อ่านไฟล์ Excel "AR & AP for Overseas": ชีต RAW DATA (และ FORCAST ถ้ามี)
 *   CN = เราเป็นหนี้เขา (Payable) · DB = เราเป็นเจ้าหนี้ (Receivable) · PAID = รายการชำระหักกลบ
 * ใน RAW DATA ยอด CN เป็นลบ ยอด DB เป็นบวก — ยอดคงค้างของเอกสาร = ผลรวมทุกแถวของเอกสารนั้น
 */

export interface SoaEntry {
  agent: string;
  docNo: string;
  jobNo: string;
  year: number;
  month: number;
  amount: number;
  type: "CN" | "DB" | "PAID";
  paidDate: string;
}

export interface SoaForecast {
  jobNo: string;
  agent: string;
  consignee: string;
  etd: string;
  eta: string;
  amount: number;
  currency: string;
  sale: string;
  docNo: string;
  term: string;
}

export interface SoaData {
  entries: SoaEntry[];
  forecast: SoaForecast[];
}

export interface SoaSnapshot extends SoaData {
  fileName: string;
  importedAt: string;
}

export interface SoaDocument {
  key: string;
  agent: string;
  docNo: string;
  jobNo: string;
  kind: "CN" | "DB";
  /** yyyy-mm ของเอกสาร */
  period: string;
  /** ยอดเอกสาร / ชำระแล้ว / คงเหลือ — แสดงเป็นค่าบวกทั้ง CN และ DB */
  amount: number;
  paid: number;
  balance: number;
  paidDate: string;
  currency: string;
  open: boolean;
}

export interface SoaAgentRow {
  agent: string;
  payable: number;
  receivable: number;
  /** บวก = เราต้องรับ, ลบ = เราต้องจ่าย */
  net: number;
  openDocs: number;
  totalDocs: number;
  oldest: string;
}

const round = (n: number) => Math.round(n * 100) / 100;
const formatBangkokDate = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(d);
const text = (v: unknown) =>
  v instanceof Date ? formatBangkokDate(v) : String(v ?? "").replace(/\s+/g, " ").trim();
const parseNum = (v: unknown) =>
  typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, "").trim());

/** "30.07.26" / "30.07.2026" → "2026-07-30" (รูปแบบอื่นคืนค่าเดิม) */
function isoDmy(v: unknown): string {
  const s = text(v);
  const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  if (!m) return s;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function headerIndex(rows: unknown[][], required: string[]): { row: number; cols: string[] } | null {
  for (let i = 0; i < Math.min(12, rows.length); i++) {
    const cols = (rows[i] || []).map((c) => text(c).toUpperCase());
    if (required.every((r) => cols.includes(r))) return { row: i, cols };
  }
  return null;
}

export function parseRawData(rows: unknown[][]): SoaEntry[] {
  const head = headerIndex(rows, ["SUPPLIER NAME", "DB/CR NO", "AMOUNT"]);
  if (!head) throw new Error("ไม่พบหัวคอลัมน์ Supplier name / DB/CR No / AMOUNT ในชีต RAW DATA");
  const col = (name: string) => {
    const i = head.cols.indexOf(name);
    if (i < 0) throw new Error(`ไม่พบคอลัมน์ ${name} ในชีต RAW DATA`);
    return i;
  };
  const c = {
    agent: col("SUPPLIER NAME"),
    doc: col("DB/CR NO"),
    job: col("JOB NO."),
    year: col("YEAR"),
    month: col("MONTH"),
    amount: col("AMOUNT"),
    type: col("DB"),
    paid: col("PAID"),
  };
  const entries: SoaEntry[] = [];
  rows.slice(head.row + 1).forEach((r, i) => {
    const agent = text(r[c.agent]);
    const docNo = text(r[c.doc]);
    if (!agent && !docNo) return;
    const type = text(r[c.type]).toUpperCase();
    const amount = parseNum(r[c.amount]);
    const line = head.row + i + 2;
    if (type !== "CN" && type !== "DB" && type !== "PAID") {
      throw new Error(`RAW DATA แถว ${line}: ประเภทต้องเป็น CN, DB หรือ PAID (พบ "${type}")`);
    }
    if (!Number.isFinite(amount)) throw new Error(`RAW DATA แถว ${line}: ยอดเงินไม่ใช่ตัวเลข`);
    const y = Number(r[c.year]) || 0;
    entries.push({
      agent,
      docNo,
      jobNo: text(r[c.job]),
      year: y && y < 100 ? 2000 + y : y,
      month: Number(r[c.month]) || 0,
      amount,
      type,
      paidDate: isoDmy(r[c.paid]),
    });
  });
  if (entries.length === 0) throw new Error("ชีต RAW DATA ไม่มีรายการ");
  return entries;
}

export function parseForecast(rows: unknown[][]): SoaForecast[] {
  const head = headerIndex(rows, ["JOB", "AGENT", "CURRENCY"]);
  if (!head) return [];
  const i = (name: string) => head.cols.indexOf(name);
  const get = (r: unknown[], name: string) => (i(name) >= 0 ? r[i(name)] : "");
  return rows
    .slice(head.row + 1)
    .map((r) => ({
      jobNo: text(get(r, "JOB")),
      agent: text(get(r, "AGENT")),
      consignee: text(get(r, "CONSIGNEE")),
      etd: isoDmy(get(r, "ETD")),
      eta: isoDmy(get(r, "ETA")),
      amount: parseNum(get(r, "AMOUNT")) || 0,
      currency: text(get(r, "CURRENCY")).toUpperCase(),
      sale: text(get(r, "SALE NAME")),
      docNo: text(get(r, "DB/CN")),
      term: text(get(r, "TERM")),
    }))
    .filter((f) => f.jobNo);
}

export function buildDocuments(data: SoaData): SoaDocument[] {
  const currency = new Map(data.forecast.filter((f) => f.docNo).map((f) => [f.docNo, f.currency]));
  const groups = new Map<string, SoaEntry[]>();
  for (const e of data.entries) {
    const key = `${e.agent}|${e.docNo}|${e.jobNo}`;
    const g = groups.get(key);
    if (g) g.push(e);
    else groups.set(key, [e]);
  }
  return Array.from(groups, ([key, list]) => {
    const original = list.filter((e) => e.type !== "PAID");
    const first = original[0] || list[0];
    const balanceRaw = round(list.reduce((s, e) => s + e.amount, 0));
    const originalRaw = round(original.reduce((s, e) => s + e.amount, 0));
    const kind: "CN" | "DB" = first.type === "DB" ? "DB" : first.type === "CN" ? "CN" : first.amount > 0 ? "CN" : "DB";
    const sign = kind === "CN" ? -1 : 1;
    return {
      key,
      agent: first.agent,
      docNo: first.docNo,
      jobNo: first.jobNo,
      kind,
      period: first.year && first.month ? `${first.year}-${String(first.month).padStart(2, "0")}` : "",
      amount: round(sign * originalRaw),
      paid: round(sign * (originalRaw - balanceRaw)),
      balance: round(sign * balanceRaw),
      paidDate: Array.from(new Set(list.map((e) => e.paidDate).filter(Boolean))).sort().join(", "),
      currency: currency.get(first.docNo) || "",
      open: Math.abs(balanceRaw) > 0.009,
    };
  });
}

export function summarize(docs: SoaDocument[]) {
  const open = docs.filter((d) => d.open);
  const payable = round(open.filter((d) => d.kind === "CN").reduce((s, d) => s + d.balance, 0));
  const receivable = round(open.filter((d) => d.kind === "DB").reduce((s, d) => s + d.balance, 0));
  return {
    payable,
    receivable,
    net: round(receivable - payable),
    payableDocs: open.filter((d) => d.kind === "CN").length,
    receivableDocs: open.filter((d) => d.kind === "DB").length,
  };
}

/** สรุปยอดรวมแบบหักกลบรายบริษัท (ตรงกับชีต NET ใน Excel: SUMIF < 0 / > 0) */
export function summarizeByAgent(rows: SoaAgentRow[]) {
  const payable = round(rows.filter((r) => r.net < -0.004).reduce((s, r) => s - r.net, 0));
  const receivable = round(rows.filter((r) => r.net > 0.004).reduce((s, r) => s + r.net, 0));
  return {
    payable,
    receivable,
    net: round(receivable - payable),
    payableAgents: rows.filter((r) => r.net < -0.004).length,
    receivableAgents: rows.filter((r) => r.net > 0.004).length,
  };
}

export function agentRows(docs: SoaDocument[]): SoaAgentRow[] {
  const map = new Map<string, SoaDocument[]>();
  for (const d of docs) {
    const g = map.get(d.agent);
    if (g) g.push(d);
    else map.set(d.agent, [d]);
  }
  return Array.from(map, ([agent, list]) => {
    const s = summarize(list);
    const open = list.filter((d) => d.open);
    return {
      agent,
      payable: s.payable,
      receivable: s.receivable,
      net: s.net,
      openDocs: open.length,
      totalDocs: list.length,
      oldest: open.map((d) => d.period).filter(Boolean).sort()[0] || "",
    };
  });
}

/** อายุหนี้นับเป็นเดือน (ข้อมูลต้นทางมีแค่เดือน/ปี): 0 = เดือนปัจจุบัน … 3 = 3 เดือนขึ้นไป */
export function agingBucket(period: string, today: string): 0 | 1 | 2 | 3 {
  if (!period) return 3;
  const [y, m] = period.split("-").map(Number);
  const [ty, tm] = today.split("-").map(Number);
  return Math.max(0, Math.min(3, (ty - y) * 12 + (tm - m))) as 0 | 1 | 2 | 3;
}

/** งานในชีต FORCAST ที่ยังไม่มีเลขเอกสาร และยังไม่อยู่ใน RAW DATA */
export function unbilledForecast(data: SoaData): SoaForecast[] {
  const jobs = new Set(data.entries.map((e) => e.jobNo));
  return data.forecast.filter((f) => !f.docNo && !jobs.has(f.jobNo));
}

const firstWord = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").trim().split(/\s+/)[0] || "";

/** จุดที่ข้อมูลในไฟล์ขัดกันเอง ให้ผู้ใช้ตรวจ (ไม่แก้ข้อมูล) */
export function soaWarnings(data: SoaData, today: string): string[] {
  const out: string[] = [];
  const byDoc = new Map<string, SoaEntry>();
  for (const e of data.entries) if (e.type !== "PAID" && !byDoc.has(e.docNo)) byDoc.set(e.docNo, e);
  for (const f of data.forecast) {
    const e = f.docNo ? byDoc.get(f.docNo) : undefined;
    if (!e) continue;
    if (e.jobNo !== f.jobNo) out.push(`${f.docNo}: Job No. ไม่ตรงกัน — RAW DATA ${e.jobNo} / FORCAST ${f.jobNo}`);
    if (f.agent && firstWord(e.agent) !== firstWord(f.agent)) {
      out.push(`${f.docNo}: ชื่อบริษัทไม่ตรงกัน — RAW DATA ${e.agent} / FORCAST ${f.agent}`);
    }
  }
  const parsedToday = Date.parse(today);
  const limit = Number.isFinite(parsedToday)
    ? new Date(parsedToday + 45 * 86400000).toISOString().slice(0, 10)
    : null;
  if (limit) {
    for (const e of data.entries) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(e.paidDate) && e.paidDate > limit) {
        out.push(`${e.docNo} (${e.jobNo}): วันที่ชำระ ${e.paidDate} อยู่ในอนาคต อาจพิมพ์ปีผิด`);
      }
    }
  }
  return Array.from(new Set(out));
}

/** ยอดรายเดือน 12 ช่อง + ช่องที่ 13 = รวมทั้งปี */
export interface SoaMonthRow {
  /** CN แสดงเป็นค่าบวก = ยอดที่เราเป็นหนี้เขา */
  cn: number[];
  /** DN (DB ใน RAW DATA) ตามค่าในไฟล์ */
  dn: number[];
  /** PAID ตามค่าในไฟล์: บวก = จ่าย CN, ลบ = รับชำระ DN */
  paid: number[];
  /** CN − PAID − DN: บวก = เรายังต้องจ่าย, ลบ = เรายังต้องรับ */
  total: number[];
}

const emptyMonthRow = (): SoaMonthRow => ({
  cn: Array(13).fill(0),
  dn: Array(13).fill(0),
  paid: Array(13).fill(0),
  total: Array(13).fill(0),
});

export const soaYears = (entries: SoaEntry[]) =>
  Array.from(new Set(entries.map((e) => e.year).filter(Boolean))).sort((a, b) => b - a);

/** สรุป CN / DN / PAID / Total ราย 12 เดือนของปีที่เลือก — ทั้งหมด และรายบริษัท */
export function monthlyMatrix(entries: SoaEntry[], year: number) {
  const all = emptyMonthRow();
  const byAgent = new Map<string, SoaMonthRow>();
  for (const e of entries) {
    if (e.year !== year || e.month < 1 || e.month > 12) continue;
    let row = byAgent.get(e.agent);
    if (!row) byAgent.set(e.agent, (row = emptyMonthRow()));
    for (const r of [all, row]) {
      for (const i of [e.month - 1, 12]) {
        if (e.type === "CN") r.cn[i] -= e.amount;
        else if (e.type === "DB") r.dn[i] += e.amount;
        else r.paid[i] += e.amount;
      }
    }
  }
  const finish = (r: SoaMonthRow) => {
    for (let i = 0; i < 13; i++) {
      r.cn[i] = round(r.cn[i]);
      r.dn[i] = round(r.dn[i]);
      r.paid[i] = round(r.paid[i]);
      r.total[i] = round(r.cn[i] - r.paid[i] - r.dn[i]);
    }
    return r;
  };
  finish(all);
  return { all, agents: Array.from(byAgent, ([agent, row]) => ({ agent, row: finish(row) })) };
}
