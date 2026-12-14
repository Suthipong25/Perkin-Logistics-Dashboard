/**
 * ============================================================================
 * API Route: POST /api/uploads (Enhanced Multi-File & Smart Sync Engine)
 * ============================================================================
 * รองรับการทำงาน:
 *   1. JSON { action: "smart_sync", deltaJobs, trips }
 *      - บันทึกทั้งงานขนส่งหลักและเที่ยวรถพร้อมกันในคราวเดียว (One-Click Sync)
 *   2. JSON { action: "apply", deltaJobs | jobs } & { action: "apply_transport", trips }
 *      - บันทึกงานแยกตาราง (Jobs หรือ Transport)
 *   3. multipart/form-data
 *      - รองรับการอัปโหลด "หลายไฟล์พร้อมกัน" (Multi-File Drop)
 *      - รองรับ autoApply=true เพื่อซิงก์บันทึกทับใน Supabase ทันที
 *      - ทำงานใน Memory 100% ปลอดภัยบน Vercel Serverless
 *
 * Route นี้แค่ตรวจสิทธิ์ อ่าน request แล้วส่งต่อให้ service — logic อยู่ที่ src/server/services/uploads/
 * ============================================================================
 */
import { NextRequest, NextResponse } from "next/server";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";
import { dataAccess } from "@/lib/permissions";
import { ServiceError, toErrorBody } from "@/server/services/service-error";
import { processUploadedFiles, runJsonAction } from "@/server/services/uploads/upload-service";

export const dynamic = "force-dynamic";

/** รับทั้งฟิลด์ files และ file; ชื่อไฟล์ซ้ำนับครั้งเดียว ไฟล์ว่างข้าม */
function collectFiles(form: FormData): File[] {
  const files: File[] = [];
  for (const item of [...form.getAll("files"), ...form.getAll("file")]) {
    if (item instanceof File && item.size > 0 && !files.some((f) => f.name === item.name)) files.push(item);
  }
  return files;
}

async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;
  const may = dataAccess(auth.user);

  try {
    const contentType = req.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return NextResponse.json({ ok: false, error: "รูปแบบ JSON ไม่ถูกต้อง" }, { status: 400 });
      }
      return NextResponse.json(await runJsonAction(body, may));
    }

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const result = await processUploadedFiles(collectFiles(form), {
        autoApply: form.get("autoApply") === "true",
        may,
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ ok: false, error: "รองรับเฉพาะ multipart/form-data หรือ JSON" }, { status: 400 });
  } catch (err: unknown) {
    if (err instanceof ServiceError) {
      return NextResponse.json(toErrorBody(err), { status: err.status });
    }
    console.error("[UPLOAD] unexpected error:", err);
    return NextResponse.json({ ok: false, error: "เกิดข้อผิดพลาดในการประมวลผลไฟล์" }, { status: 500 });
  }
}

export const POST = withActivityLog("อัปโหลด/ซิงก์ FWD", postHandler, {
  // พรีวิวไฟล์ (ยังไม่บันทึก) ไม่ต้องเก็บ log
  skip: (b) => b?.ok !== false && !b?.saved && !b?.autoApplied,
});
