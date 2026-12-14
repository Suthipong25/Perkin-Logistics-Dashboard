/**
 * Defense-in-depth auth & permission guard for API route handlers.
 * Ensures every protected route validates the session cookie and API permission
 * independently of Next.js middleware.
 */
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { canAccessApi } from "@/lib/permissions";

export type ApiAuthResult =
  | { ok: true; user: string }
  | { ok: false; response: NextResponse };

export async function requireApiAccess(req: NextRequest): Promise<ApiAuthResult> {
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบ" }, { status: 401 }),
    };
  }
  if (!canAccessApi(user, req.nextUrl.pathname)) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: "ไม่มีสิทธิ์เข้าถึงข้อมูลนี้" }, { status: 403 }),
    };
  }
  return { ok: true, user };
}

export function safeDecodeParam(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export function getTrustedClientIp(req: NextRequest): string {
  if (process.env.VERCEL) {
    const vercelIp = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (vercelIp) return vercelIp;
  }
  if (req.ip) return req.ip;
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  return "local";
}
