/**
 * AIR / OCEAN FREIGHT API
 * GET  → ชุดข้อมูล freight ปัจจุบัน
 * POST → { records: FreightRecord[], sources?: string[] } บันทึกทับ data/freight.json
 */
import { NextRequest, NextResponse } from "next/server";
import { getFreight, saveFreight } from "@/lib/data-store";
import type { FreightRecord } from "@/lib/freight-parser";

export const dynamic = "force-dynamic";

const MODES = new Set(["SI", "SE", "AI", "AE"]);

export async function GET() {
  return NextResponse.json({ ok: true, ...getFreight() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const records: FreightRecord[] = Array.isArray(body?.records) ? body.records : [];
    const valid = records.filter((r) => r && typeof r.jobNo === "string" && MODES.has(r.mode));
    if (valid.length === 0 || valid.length !== records.length) {
      return NextResponse.json({ ok: false, error: "ข้อมูลไม่ถูกต้อง: ต้องมีรายการงาน SI/SE/AI/AE" }, { status: 400 });
    }
    if (process.env.VERCEL) {
      return NextResponse.json(
        { ok: false, error: "เซิร์ฟเวอร์นี้บันทึกไฟล์ไม่ได้ ข้อมูลแสดงผลชั่วคราวเท่านั้น" },
        { status: 501 }
      );
    }
    const sources: string[] = Array.isArray(body?.sources) ? body.sources.map(String).slice(0, 20) : [];
    const dataset = { records: valid, generatedAt: new Date().toISOString(), sources };
    await saveFreight(dataset);
    return NextResponse.json({ ok: true, saved: true, count: valid.length, generatedAt: dataset.generatedAt });
  } catch (err) {
    return NextResponse.json({ ok: false, error: `บันทึกไม่สำเร็จ: ${(err as Error).message}` }, { status: 500 });
  }
}
