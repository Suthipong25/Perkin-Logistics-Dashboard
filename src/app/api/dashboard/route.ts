import { NextRequest, NextResponse } from "next/server";
import { getQuality } from "@/lib/data-store";
import { advancesRepository, jobsRepository, transportRepository } from "@/server/repositories";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";
import { parseIncludeParam, type DeferrableDataset } from "@/lib/page-data";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  // ?include=transport,advances → ส่งเฉพาะชุดที่ขอ (หน้าเว็บโหลดทีหลังเมื่อเปิดหน้าที่ใช้)
  const include = parseIncludeParam(req.nextUrl.searchParams.get("include"));
  if (include) return partialDatasets(include, auth.user);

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

const NO_STORE = { "Cache-Control": "no-store" };

async function partialDatasets(include: DeferrableDataset[], user: string) {
  const may = dataAccess(user);
  const wantTransport = include.includes("transport") && may.transport;
  const wantAdvances = include.includes("advances") && may.advances;
  try {
    const [transportRes, advancesRes] = await Promise.all([
      wantTransport ? transportRepository.list() : null,
      wantAdvances ? advancesRepository.list() : null,
    ]);
    if (transportRes?.dbFailed) {
      return NextResponse.json({ ok: false, error: "ไม่สามารถเชื่อมต่อฐานข้อมูลได้" }, { status: 503, headers: NO_STORE });
    }
    return NextResponse.json(
      {
        ok: true,
        ...(transportRes ? { transport: transportRes.data } : {}),
        ...(advancesRes ? { advances: advancesRes.data } : {}),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error("[DASHBOARD] partial route error:", err);
    return NextResponse.json({ ok: false, error: "โหลดข้อมูลไม่สำเร็จ" }, { status: 500, headers: NO_STORE });
  }
}
