import { NextRequest, NextResponse } from "next/server";
import { getJobs, getTransport, getQuality, getAdvances } from "@/lib/data-store";
import { fetchAdvancesFromPostgres, fetchJobsFromPostgres, fetchTransportFromPostgres, getDbPool } from "@/lib/db";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const [pgJobs, pgTransport, pgAdvances] = await Promise.all([
      fetchJobsFromPostgres(),
      fetchTransportFromPostgres(),
      fetchAdvancesFromPostgres(),
    ]);

    if (getDbPool() && (pgJobs === null || pgTransport === null)) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถเชื่อมต่อฐานข้อมูลได้" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
    const transport = pgTransport && pgTransport.length > 0 ? pgTransport : getTransport();
    const advances = pgAdvances && pgAdvances.length > 0 ? pgAdvances : getAdvances();
    const may = dataAccess(auth.user);

    return NextResponse.json(
      {
        jobs,
        ...(may.transport ? { transport } : {}),
        quality: getQuality(),
        ...(may.advances ? { advances } : {}),
        timestamp: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (err) {
    console.error("[DASHBOARD] route error:", err);
    return NextResponse.json(
      { ok: false, error: "โหลดข้อมูลแดชบอร์ดไม่สำเร็จ" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
