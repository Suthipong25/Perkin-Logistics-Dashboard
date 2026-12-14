/**
 * GET   /api/jobs/[jobNo]?id=  → รายละเอียดงาน (ระบุ id เมื่อเลขงานซ้ำ)
 * PATCH /api/jobs/[jobNo]      → แก้ไขฟิลด์ที่อนุญาต (logic อยู่ที่ src/server/services/jobs/)
 */
import { NextRequest, NextResponse } from "next/server";
import { withActivityLog } from "@/lib/activity-log";
import { requireApiAccess, safeDecodeParam } from "@/lib/api-auth";
import { ServiceError, toErrorBody } from "@/server/services/service-error";
import { editJob, getJob } from "@/server/services/jobs/job-edit-service";

export const dynamic = "force-dynamic";

type Ctx = { params: { jobNo: string } };

const badJobNo = () => NextResponse.json({ ok: false, error: "หมายเลขงานไม่ถูกต้อง" }, { status: 400 });

export async function GET(req: NextRequest, { params }: Ctx) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const jobNo = safeDecodeParam(params.jobNo);
  if (!jobNo) return badJobNo();

  const job = await getJob(jobNo, req.nextUrl.searchParams.get("id"));
  if (!job) return NextResponse.json({ error: "ไม่พบหมายเลขงานนี้" }, { status: 404 });
  return NextResponse.json({ ok: true, job }, { headers: { "Cache-Control": "no-store" } });
}

async function patchHandler(req: NextRequest, { params }: Ctx) {
  const auth = await requireApiAccess(req);
  if (!auth.ok) return auth.response;

  const jobNo = safeDecodeParam(params.jobNo);
  if (!jobNo) return badJobNo();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "รูปแบบข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }

  try {
    return NextResponse.json(await editJob(jobNo, body));
  } catch (err) {
    if (!(err instanceof ServiceError)) throw err;
    // 404 เดิมของ route นี้ไม่มีฟิลด์ ok — คงรูปแบบไว้ให้ client เดิม
    const errBody = err.status === 404 ? { error: err.message } : toErrorBody(err);
    return NextResponse.json(errBody, { status: err.status });
  }
}

export const PATCH = withActivityLog("แก้ไข Job", patchHandler, {
  extra: (ctx) => ({ jobNo: safeDecodeParam(ctx.params.jobNo) ?? ctx.params.jobNo }),
});
