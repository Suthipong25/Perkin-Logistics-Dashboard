import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { getJobs, updateJobInMemory } from "@/lib/data-store";
import {
  updateJobInPostgres,
  fetchJobByNoFromPostgres,
  fetchJobRowsByNoFromPostgres,
  getDbPool,
} from "@/lib/db";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess, safeDecodeParam } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const SHEET_COLUMN_MAP: Record<
  string,
  Record<string, string>
> = {
  "SEA Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "L",
    do: "N",
    customs: "O",
    cleared: "P",
    updateStatus: "X",
    remark: "Y",
  },
  "AIR Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "J",
    do: "L",
    customs: "M",
    cleared: "N",
    updateStatus: "V",
    remark: "W",
  },
  "Air Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "AIR Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "SEA Export": {
    job: "G",
    status: "F",
    etd: "D",
    eta: "E",
    customer: "H",
    bl: "J",
    draft: "K",
    advance: "O",
    do: "T",
    customs: "Q",
    cleared: "S",
    updateStatus: "AD",
    remark: "AE",
  },
  Freight: {
    job: "E",
    status: "D",
    etd: "A",
    eta: "B",
    customer: "F",
    updateStatus: "AA",
    remark: "AB",
  },
};

export async function GET(
  req: NextRequest,
  { params }: { params: { jobNo: string } }
) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const jobNo = safeDecodeParam(params.jobNo);
  if (!jobNo) {
    return NextResponse.json({ ok: false, error: "หมายเลขงานไม่ถูกต้อง" }, { status: 400 });
  }
  const requestedId = req.nextUrl.searchParams.get("id");
  let currentJob = null;
  if (requestedId) {
    const pgRows = await fetchJobRowsByNoFromPostgres(jobNo);
    const list = pgRows && pgRows.length > 0 ? pgRows : getJobs().filter((j) => j.jobNo === jobNo);
    currentJob = list.find((j) => String(j.id) === requestedId) || null;
  } else {
    currentJob =
      (await fetchJobByNoFromPostgres(jobNo)) ||
      getJobs().find((j) => j.jobNo === jobNo) ||
      null;
  }
  if (!currentJob) {
    return NextResponse.json({ error: "ไม่พบหมายเลขงานนี้" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, job: currentJob }, { headers: { "Cache-Control": "no-store" } });
}

async function patchHandler(
  req: NextRequest,
  { params }: { params: { jobNo: string } }
) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const jobNo = safeDecodeParam(params.jobNo);
  if (!jobNo) {
    return NextResponse.json({ ok: false, error: "หมายเลขงานไม่ถูกต้อง" }, { status: 400 });
  }
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }

  // 1. หาแถวที่จะแก้ — เลขงานซ้ำได้ จึงต้องระบุด้วย id
  const pgRows = await fetchJobRowsByNoFromPostgres(jobNo);
  const candidates =
    pgRows && pgRows.length > 0 ? pgRows : getJobs().filter((j) => j.jobNo === jobNo);
  if (candidates.length === 0) {
    return NextResponse.json({ error: "ไม่พบหมายเลขงานนี้" }, { status: 404 });
  }
  const requestedId = body.id ? String(body.id) : "";
  const currentJob = requestedId
    ? candidates.find((j) => String(j.id) === requestedId)
    : candidates.length === 1
    ? candidates[0]
    : undefined;
  if (!currentJob) {
    return NextResponse.json(
      { ok: false, error: "ระบุงานที่จะแก้ไม่ได้ (เลขงานซ้ำหรือข้อมูลเปลี่ยนแล้ว) กรุณารีเฟรชหน้าแล้วลองใหม่" },
      { status: 409 }
    );
  }
  const rowId = currentJob.id ? String(currentJob.id) : undefined;

  // 2. Whitelist ฟิลด์ที่อนุญาตให้แก้ไขผ่านหน้าเว็บ (ไม่รวม status / statusDetail / statusRaw และไม่เปิดให้แก้ customer/consignee)
  const stringKeys = [
    "bl",
    "mbl",
    "hbl",
    "invoiceNo",
    "declarationNo",
    "containerType",
    "etd",
    "eta",
    "jobDate",
    "draftDate",
    "customsDate",
    "doDate",
    "clearDate",
    "advanceDate",
    "updateStatus",
    "remark",
  ] as const;
  const boolKeys = [
    "draftCustoms",
    "advanceDoc",
    "doReleased",
    "customsFiled",
    "cleared",
  ] as const;

  const sanitizedPatch: Record<string, string | boolean | null> = {};
  for (const k of stringKeys) {
    const val = (body as Record<string, unknown>)[k];
    if (val === undefined) continue;
    if (val !== null && typeof val !== "string") {
      return NextResponse.json({ ok: false, error: `ค่าของฟิลด์ ${k} ไม่ถูกต้อง` }, { status: 400 });
    }
    sanitizedPatch[k] = val === null ? null : val.slice(0, 1000);
  }
  for (const k of boolKeys) {
    const val = (body as Record<string, unknown>)[k];
    if (val === undefined) continue;
    if (typeof val !== "boolean") {
      return NextResponse.json({ ok: false, error: `ค่าของฟิลด์ ${k} ไม่ถูกต้อง` }, { status: 400 });
    }
    sanitizedPatch[k] = val;
  }

  // 3. จัดการเลข version บนฝั่งเซิร์ฟเวอร์เท่านั้น (Last-Write-Wins)
  const currentVersion = (currentJob as { version?: number }).version || 1;
  const nextVersion = currentVersion + 1;

  // 4. บันทึกลง PostgreSQL ก่อน — ถ้าบันทึกไม่ได้ต้องแจ้ง error ห้ามตอบว่าสำเร็จ
  const dbRequired = Boolean(process.env.VERCEL) || Boolean(getDbPool());
  const dbSynced = await updateJobInPostgres(
    jobNo,
    { ...sanitizedPatch, version: nextVersion },
    rowId
  ).catch((err) => {
    console.error("[DB] update connection error:", err);
    return false;
  });
  if (dbRequired && !dbSynced) {
    return NextResponse.json(
      { ok: false, error: "บันทึกลงฐานข้อมูลไม่สำเร็จ ข้อมูลยังไม่ถูกแก้ไข กรุณาลองใหม่" },
      { status: 500 }
    );
  }

  // 5. สร้างรายการแก้ไขและส่ง Webhook ไปหา n8n (POST /webhook/job-edit-v031)
  const editId = crypto.randomUUID();
  const sourceSheet = currentJob.sourceSheet || currentJob.service || "SEA Import";
  const sourceRow = currentJob.sourceRow || 2;
  // sourceSheet อาจเป็นชื่อเดือน จึงเลือก map จากประเภทบริการเป็นลำดับถัดไป (ไม่พบ = ไม่ส่ง webhook)
  const cols = SHEET_COLUMN_MAP[sourceSheet] || SHEET_COLUMN_MAP[currentJob.service];

  const webhookPayload = {
    editId,
    jobNo,
    sourceSheet,
    sourceRow,
    expectedVersion: currentVersion,
    excelColMap: cols,
    changes: {
      etd: sanitizedPatch.etd,
      eta: sanitizedPatch.eta,
      draftDate: sanitizedPatch.draftDate,
      customsDate: sanitizedPatch.customsDate,
      doDate: sanitizedPatch.doDate,
      clearDate: sanitizedPatch.clearDate,
      advanceDate: sanitizedPatch.advanceDate,
      updateStatus: sanitizedPatch.updateStatus,
      remark: sanitizedPatch.remark,
    },
  };

  const n8nWebhookUrl = process.env.N8N_EDIT_WEBHOOK_URL;
  const secret = process.env.WEBHOOK_HMAC_SECRET;
  let syncedViaN8n = false;
  if (n8nWebhookUrl && secret && cols) {
    try {
      const rawBody = JSON.stringify(webhookPayload);
      const signature = crypto
        .createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");

      const resp = await fetch(n8nWebhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Signature": signature,
        },
        body: rawBody,
        signal: AbortSignal.timeout(8000),
      });
      syncedViaN8n = resp.ok;
    } catch {
      syncedViaN8n = false;
    }
  }

  // 6. อัปเดตข้อมูลในระบบเว็บ (local mirror)
  const updated = updateJobInMemory(
    jobNo,
    { ...sanitizedPatch, version: nextVersion },
    rowId
  );

  const finalJob = dbSynced
    ? {
        ...currentJob,
        ...sanitizedPatch,
        version: nextVersion,
      }
    : updated || {
        ...currentJob,
        ...sanitizedPatch,
        version: nextVersion,
      };

  return NextResponse.json({
    ok: true,
    editId,
    syncedToExcel: syncedViaN8n,
    syncedViaN8n,
    syncedToDb: dbSynced,
    job: finalJob,
    version: nextVersion,
  });
}

export const PATCH = withActivityLog("แก้ไข Job", patchHandler, {
  extra: (ctx) => ({ jobNo: safeDecodeParam(ctx.params.jobNo) ?? ctx.params.jobNo }),
});
