/**
 * นำเข้า ADVANCE REPORT (.xls)
 * POST form-data: file, apply ("true" = บันทึก) — ไม่ส่ง apply = พรีวิว ไม่เขียนข้อมูล
 */
import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { advancesRepository } from "@/server/repositories";
import { advancesToSave, parseAdvanceReport, planAdvanceImport } from "@/lib/advance-parser";
import type { AdvanceRecord } from "@/types/dashboard";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_EXT = /\.(xlsx?|csv)$/i;

const brief = (list: AdvanceRecord[]) =>
  list.slice(0, 50).map(({ advNo, jobNo, customer, clearNo }) => ({ advNo, jobNo, customer, clearNo }));

async function postHandler(req: NextRequest) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ ok: false, error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
    }
    if (!ALLOWED_EXT.test(file.name)) {
      return NextResponse.json({ ok: false, error: "รองรับเฉพาะไฟล์ .xls, .xlsx หรือ .csv" }, { status: 400 });
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ ok: false, error: "ไฟล์มีขนาดใหญ่เกิน 15 MB" }, { status: 413 });
    }

    let incoming: AdvanceRecord[];
    try {
      const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
      if (!wb.SheetNames.length) {
        return NextResponse.json({ ok: false, error: "ไม่พบชีตข้อมูลในไฟล์ Excel" }, { status: 400 });
      }
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], {
        header: 1,
        defval: "",
        raw: true,
      });
      incoming = parseAdvanceReport(rows);
    } catch (err) {
      return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 400 });
    }

    const existing = await advancesRepository.listFromDatabase();
    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "เชื่อมต่อฐานข้อมูลไม่ได้ ยังไม่มีข้อมูลใดถูกบันทึก" },
        { status: 503 }
      );
    }

    const plan = planAdvanceImport(existing, incoming);
    const summary = {
      total: incoming.length,
      uncleared: incoming.filter((r) => r.state !== "cleared").length,
      newUncleared: plan.newUncleared.length,
      newCleared: plan.newCleared.length,
      movedToCleared: plan.movedToCleared.length,
      updated: plan.updated.length,
      skippedOlder: plan.skippedOlder.length,
      unchanged: plan.unchanged,
    };

    if (form.get("apply") !== "true") {
      return NextResponse.json({
        ok: true,
        saved: false,
        filename: file.name,
        summary,
        movedToCleared: brief(plan.movedToCleared),
        newRecords: brief([...plan.newUncleared, ...plan.newCleared]),
      });
    }

    const res = await advancesRepository.upsert(advancesToSave(plan));
    if (!res.success) {
      console.error("[ADVANCES] upsert failed:", res.error);
      return NextResponse.json({ ok: false, error: "บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่" }, { status: 500 });
    }
    const refreshed = await advancesRepository.listFromDatabase();
    return NextResponse.json({
      ok: true,
      saved: true,
      filename: file.name,
      summary,
      advances: refreshed ?? existing,
    });
  } catch (err) {
    console.error("[ADVANCES] route error:", err);
    return NextResponse.json({ ok: false, error: "เกิดข้อผิดพลาดระหว่างประมวลผลไฟล์" }, { status: 500 });
  }
}

export const POST = withActivityLog("อัปโหลด Advance Report", postHandler, {
  skip: (b) => b?.saved === false,
});
