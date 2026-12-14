/**
 * สร้างไฟล์ Excel จากข้อมูลปัจจุบันของระบบ (ใช้ทั้งปุ่มส่งออกและการสำรองข้อมูล)
 * ไฟล์นี้เป็นข้อมูลล้วน ไม่ใช่รูปแบบของไฟล์ 2026 Booking Report
 */
import * as XLSX from "xlsx";
import { AdvanceRecord, JobRecord, TransportRecord } from "@/types/dashboard";
import {
  fetchAdvancesFromPostgres,
  fetchJobsFromPostgres,
  fetchTransportFromPostgres,
  getDbPool,
} from "@/lib/db";
import { getAdvances, getJobs, getTransport } from "@/lib/data-store";

export class DatabaseUnavailableError extends Error {
  constructor() {
    super("อ่านฐานข้อมูลไม่ได้ จึงไม่สร้างไฟล์ เพื่อป้องกันการนำข้อมูลเก่าไปใช้ กรุณาลองใหม่");
    this.name = "DatabaseUnavailableError";
  }
}

export interface ExportData {
  jobs: JobRecord[];
  transport: TransportRecord[];
  advances: AdvanceRecord[];
  jobsSource: string;
  advancesSource: string;
}

const FROM_DB = "ฐานข้อมูล PostgreSQL";
const FROM_FILE = "ไฟล์ข้อมูลในเครื่อง (data/*.json)";

export async function loadExportData(): Promise<ExportData> {
  if (!getDbPool()) {
    // บน Vercel ต้องมีฐานข้อมูล ไฟล์ที่ติดไปกับ deployment อาจเก่า
    if (process.env.VERCEL) throw new DatabaseUnavailableError();
    return {
      jobs: getJobs(),
      transport: getTransport(),
      advances: getAdvances(),
      jobsSource: FROM_FILE,
      advancesSource: FROM_FILE,
    };
  }
  const [jobs, transport, advances] = await Promise.all([
    fetchJobsFromPostgres(),
    fetchTransportFromPostgres(),
    fetchAdvancesFromPostgres(),
  ]);
  if (jobs === null || transport === null || (process.env.VERCEL && advances === null)) {
    throw new DatabaseUnavailableError();
  }
  return {
    jobs,
    transport,
    advances: advances ?? getAdvances(),
    jobsSource: FROM_DB,
    advancesSource: advances ? FROM_DB : `${FROM_FILE} — อ่านตาราง advances ไม่ได้ อาจไม่ใช่ข้อมูลล่าสุด`,
  };
}

const CELL_LIMIT = 32767;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

function sanitizeCellString(s: string): string {
  const safe = FORMULA_PREFIX_RE.test(s) ? `'${s}` : s;
  return safe.slice(0, CELL_LIMIT);
}

function toSheet(records: object[]): XLSX.WorkSheet {
  const header: string[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (!seen.has(key)) {
        seen.add(key);
        header.push(key);
      }
    }
  }
  const rows = records.map((record) => {
    const row: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      const flat = value !== null && typeof value === "object" ? JSON.stringify(value) : value;
      row[key] = typeof flat === "string" ? sanitizeCellString(flat) : flat;
    }
    return row;
  });
  return XLSX.utils.json_to_sheet(rows, { header });
}

/** เวลาไทยรูปแบบ YYYY-MM-DD_HH-mm-ss */
export function bangkokStamp(now = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
}

export function buildWorkbook(data: ExportData, stamp: string): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ["Perkin Logistics — ข้อมูลจากเว็บ Dashboard"],
      ["สร้างเมื่อ (เวลาไทย)", stamp],
      ["แหล่งข้อมูลงานและเที่ยวรถ", data.jobsSource],
      ["แหล่งข้อมูลเงินทดรอง", data.advancesSource],
      ["จำนวนงาน", data.jobs.length],
      ["จำนวนเที่ยวรถ", data.transport.length],
      ["จำนวนเงินทดรอง", data.advances.length],
      ["คำเตือน", "ไม่ใช่รูปแบบไฟล์ 2026 Booking Report ห้ามนำไปทับไฟล์บน SharePoint"],
    ]),
    "Info"
  );
  XLSX.utils.book_append_sheet(workbook, toSheet(data.jobs), "Jobs");
  XLSX.utils.book_append_sheet(workbook, toSheet(data.transport), "Transport");
  XLSX.utils.book_append_sheet(workbook, toSheet(data.advances), "Advances");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
}
