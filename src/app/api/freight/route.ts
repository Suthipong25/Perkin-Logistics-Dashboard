/**
 * AIR / OCEAN FREIGHT API
 * GET  → ชุดข้อมูล freight ปัจจุบัน (Supabase ก่อน ถ้าไม่มีใช้ data/freight.json)
 * POST → { records: FreightRecord[], sources?: string[] } บันทึกทับทั้งชุด
 *        บันทึกลง Supabase (public.freight_jobs) และสำเนาลง data/freight.json เมื่อไม่ได้รันบน Vercel
 */
import { NextRequest, NextResponse } from "next/server";
import { getFreight, saveFreight } from "@/lib/data-store";
import { fetchFreightFromPostgres, getDbPool, replaceFreightInPostgres } from "@/lib/db";
import type { FreightDataset, FreightRecord } from "@/lib/freight-parser";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const MODES = new Set(["SI", "SE", "AI", "AE"]);

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const pg = await fetchFreightFromPostgres();
  const dataset = pg && pg.records.length > 0 ? pg : getFreight();
  return NextResponse.json(
    { ok: true, source: pg && pg.records.length > 0 ? "postgres" : "file", ...dataset },
    { headers: { "Cache-Control": "no-store" } }
  );
}

async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ ok: false, error: "รูปแบบ JSON ไม่ถูกต้อง" }, { status: 400 });
    }
    const records: FreightRecord[] = Array.isArray(body?.records) ? body.records : [];
    const valid = records.filter((r) => r && typeof r.jobNo === "string" && r.jobNo.trim() !== "" && MODES.has(r.mode));
    if (valid.length === 0 || valid.length !== records.length) {
      return NextResponse.json({ ok: false, error: "ข้อมูลไม่ถูกต้อง: ต้องมีรายการงาน SI/SE/AI/AE" }, { status: 400 });
    }
    // เลขงานซ้ำในชุดเดียวกัน: ใช้แถวหลังสุด
    const unique = Array.from(new Map(valid.map((r) => [r.jobNo, r])).values());
    const sources: string[] = Array.isArray(body?.sources) ? body.sources.map(String).slice(0, 20) : [];
    const dataset: FreightDataset = { records: unique, generatedAt: new Date().toISOString(), sources };

    const hasDb = Boolean(getDbPool());
    if (hasDb) {
      const res = await replaceFreightInPostgres(dataset);
      if (!res.success) {
        console.error("[FREIGHT] postgres save failed:", res.error);
        return NextResponse.json({ ok: false, error: "บันทึกลงฐานข้อมูลไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
      }
    }

    if (!process.env.VERCEL) {
      try {
        await saveFreight(dataset);
      } catch (err) {
        // มีฐานข้อมูลแล้ว ไฟล์เป็นแค่สำเนา — ล้มเหลวได้โดยไม่กระทบผลบันทึก
        if (!hasDb) throw err;
        console.warn("[FREIGHT] local mirror write failed:", err);
      }
    } else if (!hasDb) {
      return NextResponse.json(
        { ok: false, error: "ไม่ได้ตั้งค่าฐานข้อมูล และเซิร์ฟเวอร์นี้บันทึกไฟล์ไม่ได้ ข้อมูลแสดงผลชั่วคราวเท่านั้น" },
        { status: 501 }
      );
    }

    return NextResponse.json({
      ok: true,
      saved: true,
      target: hasDb ? "postgres" : "file",
      count: unique.length,
      generatedAt: dataset.generatedAt,
    });
  } catch (err) {
    console.error("[FREIGHT] route error:", err);
    return NextResponse.json({ ok: false, error: "บันทึกข้อมูล Freight ไม่สำเร็จ" }, { status: 500 });
  }
}

export const POST = withActivityLog("บันทึก Air/Ocean Freight", postHandler);
