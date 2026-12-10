import { NextResponse } from "next/server";
import { getDbPool } from "@/lib/db";
import { fetchStageLog } from "@/lib/stage-log";

export const dynamic = "force-dynamic";

/** Log วันที่งานเข้าแต่ละสถานะ (สำหรับกราฟสถานะรายวัน) — ไม่มีฐานข้อมูลคืนรายการว่าง */
export async function GET() {
  const p = getDbPool();
  if (!p) return NextResponse.json({ ok: true, entries: [] });
  try {
    const entries = await fetchStageLog(p);
    return NextResponse.json({ ok: true, entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (err: any) {
    console.error("[API] stage-log error:", err);
    return NextResponse.json({ ok: false, entries: [], error: "อ่าน log สถานะไม่สำเร็จ" }, { status: 500 });
  }
}
