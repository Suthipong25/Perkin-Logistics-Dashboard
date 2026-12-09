/**
 * นำเข้า ADVANCE REPORT (.xls)
 * POST form-data: file, apply ("true" = บันทึก) — ไม่ส่ง apply = พรีวิว ไม่เขียนข้อมูล
 */
import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { fetchAdvancesFromPostgres, upsertAdvancesToPostgres } from "@/lib/db";
import { advancesToSave, parseAdvanceReport, planAdvanceImport } from "@/lib/advance-parser";
import type { AdvanceRecord } from "@/types/dashboard";
import { withActivityLog } from "@/lib/activity-log";

export const dynamic = "force-dynamic";

const brief = (list: AdvanceRecord[]) =>
  list.slice(0, 50).map(({ advNo, jobNo, customer, clearNo }) => ({ advNo, jobNo, customer, clearNo }));

async function postHandler(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ ok: false, error: "ไม่พบไฟล์ที่อัปโหลด" }, { status: 400 });
    }

    let incoming: AdvanceRecord[];
    try {
      const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], {
        header: 1,
        defval: "",
        raw: true,
      });
      incoming = parseAdvanceReport(rows);
    } catch (err) {
      return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 400 });
    }

    const existing = await fetchAdvancesFromPostgres();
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
        summary,
        movedToCleared: brief(plan.movedToCleared),
        newRecords: brief([...plan.newUncleared, ...plan.newCleared]),
      });
    }

    const res = await upsertAdvancesToPostgres(advancesToSave(plan));
    if (!res.success) {
      return NextResponse.json({ ok: false, error: `บันทึกไม่สำเร็จ: ${res.error}` }, { status: 500 });
    }
    return NextResponse.json({ ok: true, saved: true, summary, advances: await fetchAdvancesFromPostgres() });
  } catch (err) {
    return NextResponse.json({ ok: false, error: `เกิดข้อผิดพลาด: ${(err as Error).message}` }, { status: 500 });
  }
}

export const POST = withActivityLog("อัปโหลด Advance Report", postHandler, {
  skip: (b) => b?.saved === false,
});
