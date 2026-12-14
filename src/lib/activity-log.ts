/**
 * Activity log (public.activity_log) — ใครทำอะไร เมื่อไหร่
 * ตารางสร้างด้วย sql/migrations/2026-12-09_activity_log.sql
 * บันทึก log ไม่สำเร็จจะไม่ทำให้งานหลักล้ม (แค่เขียน warning)
 */
import { NextRequest } from "next/server";
import { getDbPool } from "@/lib/db";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { getTrustedClientIp } from "@/lib/api-auth";

export type ActivityRow = {
  id: number;
  at: string;
  userId: string;
  action: string;
  ok: boolean;
  detail: Record<string, unknown>;
  ip: string;
};

export const clientIp = (req: NextRequest) => getTrustedClientIp(req);

export async function logActivity(
  req: NextRequest,
  action: string,
  detail: Record<string, unknown> = {},
  ok = true,
  userId?: string
) {
  const p = getDbPool();
  if (!p) return;
  try {
    const user = userId ?? (await verifySession(req.cookies.get(SESSION_COOKIE)?.value)) ?? "";
    await p.query(
      `INSERT INTO public.activity_log (user_id, action, ok, detail, ip) VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [user, action, ok, JSON.stringify(detail), clientIp(req)]
    );
  } catch (err: unknown) {
    console.warn("[ACTIVITY] log failed:", err instanceof Error ? err.message : err);
  }
}

export async function fetchActivity(limit = 500): Promise<{ ok: true; rows: ActivityRow[] } | { ok: false; error: string }> {
  const p = getDbPool();
  if (!p) return { ok: false, error: "ไม่ได้ตั้งค่าฐานข้อมูล" };
  try {
    const safeLimit = Math.min(Math.max(Math.trunc(Number(limit) || 500), 1), 2000);
    const res = await p.query(
      `SELECT id, at, user_id, action, ok, detail, ip FROM public.activity_log ORDER BY id DESC LIMIT $1`,
      [safeLimit]
    );
    return {
      ok: true,
      rows: res.rows.map((r) => ({
        id: Number(r.id),
        at: new Date(r.at).toISOString(),
        userId: r.user_id,
        action: r.action,
        ok: r.ok,
        detail: r.detail ?? {},
        ip: r.ip,
      })),
    };
  } catch (err: unknown) {
    console.warn("[ACTIVITY] fetch failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "อ่านประวัติการใช้งานไม่ได้ (ยังไม่ได้สร้างตาราง activity_log?)" };
  }
}

/* ---------- สรุปคำขอเป็นรายละเอียดสั้น ๆ ---------- */
const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : v);
const SENSITIVE_KEY_RE = /(password|passwd|secret|token|cookie|authorization|apikey|api_key)/i;

async function describeJsonRequest(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    if (!body || typeof body !== "object") return {};
    return Object.fromEntries(
      Object.entries(body as Record<string, unknown>).map(([k, v]) => [
        k,
        SENSITIVE_KEY_RE.test(k)
          ? "[REDACTED]"
          : Array.isArray(v)
          ? `${v.length} รายการ`
          : v && typeof v === "object"
          ? Object.keys(v as Record<string, unknown>)
          : short(v),
      ])
    );
  } catch {
    return {};
  }
}

/**
 * ห่อ route handler ที่แก้ข้อมูล: รันงานเดิมแล้วบันทึก log ว่าใครทำ สำเร็จหรือไม่
 * skip(body) = true → ไม่บันทึก (เช่น แค่พรีวิวไฟล์ ยังไม่ได้บันทึก)
 */
export function withActivityLog<C>(
  action: string,
  handler: (req: NextRequest, ctx: C) => Promise<Response>,
  opts: { skip?: (body: Record<string, unknown> | null) => boolean; extra?: (ctx: C) => Record<string, unknown> } = {}
) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    const contentType = req.headers.get("content-type") || "";
    // ไม่ clone multipart/form-data เพื่อหลีกเลี่ยงการกิน RAM ซ้ำสองเท่าตอนอัปโหลดไฟล์ใหญ่
    const jsonCopy = contentType.includes("application/json") ? req.clone() : null;
    const res = await handler(req, ctx);
    let body: Record<string, unknown> | null = null;
    if ((res.headers.get("content-type") || "").includes("application/json")) {
      body = (await res.clone().json().catch(() => null)) as Record<string, unknown> | null;
    }
    if (opts.skip?.(body)) return res;
    const ok = res.ok && body?.ok !== false;
    const normalizedFiles = Array.isArray(body?.files)
      ? body.files
          .map((f: unknown) => {
            if (typeof f === "string") return short(f);
            if (f && typeof f === "object" && "name" in f && typeof (f as { name?: unknown }).name === "string") {
              return short((f as { name: string }).name);
            }
            return "";
          })
          .filter(Boolean)
      : [];
    const reqDetail = jsonCopy
      ? await describeJsonRequest(jsonCopy)
      : contentType.includes("multipart/form-data")
      ? {
          ...(typeof body?.filename === "string" ? { files: [short(body.filename)] } : {}),
          ...(normalizedFiles.length > 0 ? { files: normalizedFiles } : {}),
        }
      : {};
    const detail: Record<string, unknown> = { ...(opts.extra?.(ctx) ?? {}), ...reqDetail };
    if (!ok) detail.error = short(body?.error || `HTTP ${res.status}`);
    await logActivity(req, action, detail, ok);
    return res;
  };
}
