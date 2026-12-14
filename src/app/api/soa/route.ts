/**
 * SOA API
 * GET  → ข้อมูลชุดล่าสุด
 * POST form-data: file (.xlsx), apply ("true" = บันทึก) — ไม่ส่ง apply = พรีวิว ไม่เขียนข้อมูล
 */
import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { fetchSoaSnapshot, insertSoaSnapshot } from "@/lib/db";
import { agentRows, buildDocuments, parseForecast, parseRawData, SoaData, summarizeByAgent } from "@/lib/soa-parser";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXT = /\.xlsx?$/i;

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status, ...NO_STORE });

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const res = await fetchSoaSnapshot();
  if (!res.ok) return fail(res.error, 503);
  return NextResponse.json({ ok: true, snapshot: res.snapshot }, NO_STORE);
}

async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") return fail("ไม่พบไฟล์ที่อัปโหลด", 400);
    if (!ALLOWED_EXT.test(file.name)) return fail("รองรับเฉพาะไฟล์ .xls หรือ .xlsx", 400);
    if (file.size > MAX_UPLOAD_BYTES) return fail("ไฟล์มีขนาดใหญ่เกิน 15 MB", 413);

    let data: SoaData;
    try {
      const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
      const sheet = (pattern: RegExp) => {
        const name = wb.SheetNames.find((s) => pattern.test(s));
        return name
          ? XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: "", raw: true })
          : null;
      };
      const raw = sheet(/^\s*raw\s*data\s*$/i);
      if (!raw) return fail("ไม่พบชีต RAW DATA ในไฟล์", 400);
      const forecast = sheet(/^\s*fore?cast\s*$/i);
      data = { entries: parseRawData(raw), forecast: forecast ? parseForecast(forecast) : [] };
    } catch (err) {
      return fail((err as Error).message, 400);
    }

    const current = await fetchSoaSnapshot();
    if (!current.ok) return fail(current.error, 503);
    const describe = (d: SoaData) => ({ rows: d.entries.length, ...summarizeByAgent(agentRows(buildDocuments(d))) });
    const preview = {
      fileName: file.name,
      next: describe(data),
      current: current.snapshot ? describe(current.snapshot) : null,
    };

    if (form.get("apply") !== "true") {
      return NextResponse.json({ ok: true, saved: false, filename: file.name, preview }, NO_STORE);
    }

    const saved = await insertSoaSnapshot(file.name, data);
    if (!saved.ok) {
      console.error("[SOA] save failed:", saved.error);
      return fail("บันทึกข้อมูล SOA ไม่สำเร็จ กรุณาลองใหม่", 500);
    }
    return NextResponse.json({ ok: true, saved: true, filename: file.name, preview, snapshot: saved.snapshot }, NO_STORE);
  } catch (err) {
    console.error("[SOA] route error:", err);
    return fail("เกิดข้อผิดพลาดระหว่างประมวลผลไฟล์ SOA", 500);
  }
}

export const POST = withActivityLog("อัปโหลด SOA", postHandler, {
  skip: (b) => b?.saved === false,
});
