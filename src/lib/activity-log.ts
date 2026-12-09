/**
 * Activity log (public.activity_log) — ใครทำอะไร เมื่อไหร่
 * ตารางสร้างด้วย sql/migrations/2026-12-09_activity_log.sql
 * บันทึก log ไม่สำเร็จจะไม่ทำให้งานหลักล้ม (แค่เขียน warning)
 */
import { NextRequest } from "next/server";
import { getDbPool } from "@/lib/db";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";

export type ActivityRow = {
  id: number;
  at: string;
  userId: string;
  action: string;
  ok: boolean;
  detail: Record<string, unknown>;
  ip: string;
};

export const clientIp = (req: NextRequest) =>
  (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.ip || "";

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
  } catch (err: any) {
    console.warn("[ACTIVITY] log failed:", err?.message);
  }
}

export async function fetchActivity(limit = 500): Promise<{ ok: true; rows: ActivityRow[] } | { ok: false; error: string }> {
  const p = getDbPool();
  if (!p) return { ok: false, error: "ไม่ได้ตั้งค่าฐานข้อมูล" };
  try {
    const res = await p.query(
      `SELECT id, at, user_id, action, ok, detail, ip FROM public.activity_log ORDER BY id DESC LIMIT $1`,
      [Math.min(Math.max(limit, 1), 2000)]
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
  } catch (err: any) {
    console.warn("[ACTIVITY] fetch failed:", err?.message);
    return { ok: false, error: "อ่านประวัติการใช้งานไม่ได้ (ยังไม่ได้สร้างตาราง activity_log?)" };
  }
}

/* ---------- สรุปคำขอเป็นรายละเอียดสั้น ๆ ---------- */
const short = (v: unknown) => (typeof v === "string" ? v.slice(0, 120) : v);

async function describeRequest(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") || "";
  try {
    if (type.includes("multipart/form-data")) {
      const form = await req.formData();
      const files = Array.from(form.values())
        .filter((v): v is File => typeof v === "object" && v !== null && "name" in v && (v as File).size > 0)
        .map((f) => f.name);
      return files.length ? { files } : {};
    }
    if (type.includes("application/json")) {
      const body = await req.json();
      if (!body || typeof body !== "object") return {};
      // อาร์เรย์ → นับจำนวน · ค่าธรรมดา → เก็บค่า (ตัดให้สั้น) · object → เก็บชื่อฟิลด์
      return Object.fromEntries(
        Object.entries(body).map(([k, v]) => [
          k,
          Array.isArray(v) ? `${v.length} รายการ` : v && typeof v === "object" ? Object.keys(v) : short(v),
        ])
      );
    }
  } catch {
    /* อ่าน body ไม่ได้ ข้ามรายละเอียด */
  }
  return {};
}

/**
 * ห่อ route handler ที่แก้ข้อมูล: รันงานเดิมแล้วบันทึก log ว่าใครทำ สำเร็จหรือไม่
 * skip(body) = true → ไม่บันทึก (เช่น แค่พรีวิวไฟล์ ยังไม่ได้บันทึก)
 */
export function withActivityLog<C>(
  action: string,
  handler: (req: NextRequest, ctx: C) => Promise<Response>,
  opts: { skip?: (body: any) => boolean; extra?: (ctx: C) => Record<string, unknown> } = {}
) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    const copy = req.clone();
    const res = await handler(req, ctx);
    let body: any = null;
    if ((res.headers.get("content-type") || "").includes("application/json")) {
      body = await res.clone().json().catch(() => null);
    }
    if (opts.skip?.(body)) return res;
    const ok = res.ok && body?.ok !== false;
    const detail: Record<string, unknown> = { ...(opts.extra?.(ctx) ?? {}), ...(await describeRequest(copy)) };
    if (!ok) detail.error = short(body?.error || `HTTP ${res.status}`);
    await logActivity(req, action, detail, ok);
    return res;
  };
}
