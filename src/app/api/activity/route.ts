/** GET /api/activity?limit=500 → ประวัติการใช้งานล่าสุด (ต้อง login — ตรวจใน middleware) */
import { NextRequest, NextResponse } from "next/server";
import { fetchActivity } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const rawLimit = Number(req.nextUrl.searchParams.get("limit"));
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.trunc(rawLimit) : 500;
  const res = await fetchActivity(limit);
  if (!res.ok) return NextResponse.json({ ok: false, error: res.error }, { status: 503 });
  return NextResponse.json({ ok: true, rows: res.rows }, { headers: { "Cache-Control": "no-store" } });
}
