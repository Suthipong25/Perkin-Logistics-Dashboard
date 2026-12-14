import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const qualityPath = path.join(process.cwd(), "data/quality_alerts.json");
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    if (!fs.existsSync(qualityPath)) {
      return NextResponse.json(
        {
          summary: { totalAlerts: 0, dateSwapsCount: 0, crossSheetDupsCount: 0, unlinkedTransportCount: 0, hiddenSheetsCount: 0 },
          dateSwaps: [],
          crossSheetDuplicates: [],
          unlinkedTransport: [],
          hiddenSheets: [],
        },
        NO_STORE
      );
    }
    const data = JSON.parse(fs.readFileSync(qualityPath, "utf-8"));
    return NextResponse.json(data, NO_STORE);
  } catch (err: unknown) {
    console.error("[QUALITY] read failed:", err);
    return NextResponse.json({ error: "อ่านข้อมูลแจ้งเตือนคุณภาพไม่สำเร็จ" }, { status: 500, ...NO_STORE });
  }
}
