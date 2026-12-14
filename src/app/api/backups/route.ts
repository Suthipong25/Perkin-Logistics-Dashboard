import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { DatabaseUnavailableError, bangkokStamp, buildWorkbook, loadExportData } from "@/lib/export-workbook";
import { getBackupsDir, saveSnapshot } from "@/lib/snapshots";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";

// ต้องอ่าน manifest ใหม่ทุกครั้ง ไม่ prerender ตอน build
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const manifestPath = path.join(getBackupsDir(), "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      return NextResponse.json({ snapshots: [] }, { headers: { "Cache-Control": "no-store" } });
    }
    const data = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
    return NextResponse.json({ snapshots: data }, { headers: { "Cache-Control": "no-store" } });
  } catch (err: unknown) {
    console.error("[BACKUPS] list failed:", err);
    return NextResponse.json({ error: "อ่านรายการไฟล์สำรองไม่สำเร็จ" }, { status: 500 });
  }
}

/**
 * สร้างไฟล์สำรองจากข้อมูลปัจจุบัน และส่งไฟล์กลับให้ดาวน์โหลดเสมอ
 * header X-Snapshot-Status: saved | too_soon | download_only | save_failed
 */
async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const data = await loadExportData();
    const stamp = bangkokStamp();
    const buffer = buildWorkbook(data, stamp);

    let status = "download_only";
    if (!process.env.VERCEL) {
      try {
        status = await saveSnapshot(buffer, stamp, {
          jobs: data.jobs.length,
          transport: data.transport.length,
        });
      } catch (saveErr) {
        console.error("[BACKUPS] save failed:", saveErr);
        status = "save_failed";
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="snapshot_${stamp}.xlsx"`,
        "X-Snapshot-Status": status,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("[BACKUPS] create failed:", err);
    const unavailable = err instanceof DatabaseUnavailableError;
    return NextResponse.json(
      { ok: false, error: unavailable ? (err as Error).message : "สร้างไฟล์สำรองไม่สำเร็จ" },
      { status: unavailable ? 503 : 500 }
    );
  }
}

export const POST = withActivityLog("สร้างไฟล์สำรอง", postHandler);
