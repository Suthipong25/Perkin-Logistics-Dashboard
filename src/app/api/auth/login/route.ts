/**
 * POST /api/auth/login  body JSON { userId, password }
 * ถูกต้อง → ตั้ง cookie session (HttpOnly) · ผิด 5 ครั้งใน 10 นาที → ล็อก 10 นาที (ต่อ IP + User ID)
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCredentials, hasUsers } from "@/lib/auth-users";
import { createSession, isSessionSecretValid, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth-session";
import { getTrustedClientIp } from "@/lib/api-auth";
import { logActivity } from "@/lib/activity-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FAILS = 5;
const MAX_USER_FAILS = 10;
const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAIL_ENTRIES = 5000;
// นับต่อ instance ของ server — กันการเดารหัสแบบง่าย ๆ ได้ แม้ไม่แชร์ข้าม instance
const fails = new Map<string, { n: number; until: number }>();

function pruneFails(now: number) {
  if (fails.size <= MAX_FAIL_ENTRIES) return;
  fails.forEach((v, k) => {
    if (v.until <= now) fails.delete(k);
  });
  while (fails.size > MAX_FAIL_ENTRIES) {
    const first = fails.keys().next().value;
    if (first === undefined) break;
    fails.delete(first);
  }
}

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const userId = typeof body.userId === "string" ? body.userId.trim().slice(0, 64) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 256) : "";
  if (!userId || !password) return fail("กรอก User ID และ Password", 400);
  if (!hasUsers() || !isSessionSecretValid()) return fail("ยังไม่ได้ตั้งค่าบัญชีผู้ใช้บนเซิร์ฟเวอร์", 503);

  const ip = getTrustedClientIp(req);
  const lowerUser = userId.toLowerCase();
  const key = `${ip}|${lowerUser}`;
  const userKey = `user|${lowerUser}`;
  const now = Date.now();
  pruneFails(now);

  const rec = fails.get(key);
  const userRec = fails.get(userKey);
  const lockedUntil = Math.max(
    rec && rec.n >= MAX_FAILS && rec.until > now ? rec.until : 0,
    userRec && userRec.n >= MAX_USER_FAILS && userRec.until > now ? userRec.until : 0
  );
  if (lockedUntil > now) {
    await logActivity(req, "Login", { error: "ถูกล็อกชั่วคราว (รหัสผิดหลายครั้ง)" }, false, userId);
    return fail(`ใส่รหัสผิดหลายครั้ง ลองใหม่ใน ${Math.ceil((lockedUntil - now) / 60000)} นาที`, 429);
  }

  const user = await checkCredentials(userId, password);
  if (!user) {
    const n = rec && rec.until > now ? rec.n + 1 : 1;
    const un = userRec && userRec.until > now ? userRec.n + 1 : 1;
    fails.set(key, { n, until: now + WINDOW_MS });
    fails.set(userKey, { n: un, until: now + WINDOW_MS });
    await logActivity(req, "Login", { error: "User ID หรือ Password ไม่ถูกต้อง" }, false, userId);
    return fail("User ID หรือ Password ไม่ถูกต้อง", 401);
  }
  fails.delete(key);
  fails.delete(userKey);

  const sessionToken = await createSession(user);
  await logActivity(req, "Login", {}, true, user);

  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
