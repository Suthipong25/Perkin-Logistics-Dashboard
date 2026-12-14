import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { getBackupsDir } from "@/lib/snapshots";
import { requireApiAccess, safeDecodeParam } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const SAFE_BACKUP_FILENAME = /^[A-Za-z0-9._-]+\.xlsx$/;

export async function GET(
  req: NextRequest,
  { params }: { params: { filename: string } }
) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const decoded = safeDecodeParam(params.filename);
    if (!decoded || !SAFE_BACKUP_FILENAME.test(decoded)) {
      return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
    }
    const filename = path.basename(decoded);
    const backupsDir = path.resolve(getBackupsDir());
    const filePath = path.resolve(backupsDir, filename);
    if (!filePath.startsWith(backupsDir + path.sep)) {
      return NextResponse.json({ error: "Invalid filename" }, { status: 400 });
    }
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: "File not found" }, { status: 404 });
    }

    const fileBuffer = fs.readFileSync(filePath);
    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: unknown) {
    console.error("[BACKUPS] download failed:", err);
    return NextResponse.json({ error: "ดาวน์โหลดไฟล์สำรองไม่สำเร็จ" }, { status: 500 });
  }
}
