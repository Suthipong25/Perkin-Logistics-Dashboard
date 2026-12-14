import { NextRequest, NextResponse } from "next/server";
import { getDbPool } from "@/lib/db";
import { fetchStageLog } from "@/lib/stage-log";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";
import { FREIGHT_ROW_PREFIX } from "@/lib/freight-parser";

export const dynamic = "force-dynamic";

/** Log วันที่งานเข้าแต่ละสถานะ (สำหรับกราฟสถานะรายวัน) — ไม่มีฐานข้อมูลคืนรายการว่าง */
export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const p = getDbPool();
  if (!p) return NextResponse.json({ ok: true, entries: [] });
  try {
    const may = dataAccess(auth.user);
    const all = await fetchStageLog(p);
    const entries = may.freight ? all : all.filter((e) => !e.key.startsWith(FREIGHT_ROW_PREFIX));
    return NextResponse.json({ ok: true, entries }, { headers: { "Cache-Control": "no-store" } });
  } catch (err: unknown) {
    console.error("[API] stage-log error:", err);
    return NextResponse.json({ ok: false, entries: [], error: "อ่าน log สถานะไม่สำเร็จ" }, { status: 500 });
  }
}
