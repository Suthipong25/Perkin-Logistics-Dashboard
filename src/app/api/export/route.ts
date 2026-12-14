import { NextRequest, NextResponse } from "next/server";
import { DatabaseUnavailableError, bangkokStamp, buildWorkbook, loadExportData } from "@/lib/export-workbook";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

/** ส่งออกข้อมูลปัจจุบันของระบบเป็นไฟล์ Excel (สร้างใหม่ทุกครั้ง) */
export async function GET(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const data = await loadExportData();
    const stamp = bangkokStamp();
    const buffer = buildWorkbook(data, stamp);

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Perkin_Web_Data_${stamp}.xlsx"`,
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    });
  } catch (err: unknown) {
    console.error("[EXPORT] failed:", err);
    const unavailable = err instanceof DatabaseUnavailableError;
    return NextResponse.json(
      { ok: false, error: unavailable ? (err as Error).message : "เกิดข้อผิดพลาดในการส่งออกไฟล์" },
      { status: unavailable ? 503 : 500 }
    );
  }
}
