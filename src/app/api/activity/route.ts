/** GET /api/activity?limit=500 → ประวัติการใช้งานล่าสุด (ต้อง login — ตรวจใน middleware) */
import { NextRequest, NextResponse } from "next/server";
import { fetchActivity } from "@/lib/activity-log";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const res = await fetchActivity(Number(req.nextUrl.searchParams.get("limit")) || 500);
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 503 });
  return NextResponse.json({ ok: true, rows: res.rows }, { headers: { "Cache-Control": "no-store" } });
}
