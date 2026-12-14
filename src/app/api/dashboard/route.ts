import { NextRequest, NextResponse } from "next/server";
import { getQuality } from "@/lib/data-store";
import { advancesRepository, jobsRepository, transportRepository } from "@/server/repositories";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const [jobsRes, transportRes, advancesRes] = await Promise.all([
      jobsRepository.list(),
      transportRepository.list(),
      advancesRepository.list(),
    ]);

    if (jobsRes.dbFailed || transportRes.dbFailed) {
      return NextResponse.json(
        { ok: false, error: "ไม่สามารถเชื่อมต่อฐานข้อมูลได้" },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    const jobs = jobsRes.data;
    const transport = transportRes.data;
    const advances = advancesRes.data;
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
