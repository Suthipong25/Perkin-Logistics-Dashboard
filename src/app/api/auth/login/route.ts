/**
 * POST /api/auth/login  body JSON { userId, password }
 * ถูกต้อง → ตั้ง cookie session (HttpOnly) + device cookie
 * ผิด 5 ครั้งใน 10 นาที ต่อ IP + User ID → ล็อก 10 นาที
 * ผิดรวม 10 ครั้งต่อ User ID (ทุก IP) → ล็อกเฉพาะเครื่องที่ไม่มี device cookie ของ user นั้น (ดู lib/login-throttle)
 */
import { NextRequest, NextResponse } from "next/server";
import { checkCredentials, hasUsers } from "@/lib/auth-users";
import {
  createDeviceToken,
  createSession,
  DEVICE_COOKIE,
  DEVICE_MAX_AGE,
  isSessionSecretValid,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  verifyDeviceToken,
} from "@/lib/auth-session";
import { getTrustedClientIp } from "@/lib/api-auth";
import { createLoginThrottle } from "@/lib/login-throttle";
import { logActivity } from "@/lib/activity-log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// นับต่อ instance ของ server — กันการเดารหัสแบบง่าย ๆ ได้ แม้ไม่แชร์ข้าม instance
const throttle = createLoginThrottle({
  maxIpUserFails: 5,
  maxUserFails: 10,
  windowMs: 10 * 60 * 1000,
  maxEntries: 5000,
});

const fail = (error: string, status: number) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const userId = typeof body.userId === "string" ? body.userId.trim().slice(0, 64) : "";
  const password = typeof body.password === "string" ? body.password.slice(0, 256) : "";
  if (!userId || !password) return fail("กรอก User ID และ Password", 400);
  if (!hasUsers() || !isSessionSecretValid()) return fail("ยังไม่ได้ตั้งค่าบัญชีผู้ใช้บนเซิร์ฟเวอร์", 503);

  const ip = getTrustedClientIp(req);
  const trustedDevice = await verifyDeviceToken(req.cookies.get(DEVICE_COOKIE)?.value, userId);
  const now = Date.now();

  const lockedUntil = throttle.check(ip, userId, trustedDevice, now);
  if (lockedUntil > now) {
    await logActivity(req, "Login", { error: "ถูกล็อกชั่วคราว (รหัสผิดหลายครั้ง)" }, false, userId);
    return fail(`ใส่รหัสผิดหลายครั้ง ลองใหม่ใน ${Math.ceil((lockedUntil - now) / 60000)} นาที`, 429);
  }

  const user = await checkCredentials(userId, password);
  if (!user) {
    throttle.recordFailure(ip, userId, trustedDevice, now);
    await logActivity(req, "Login", { error: "User ID หรือ Password ไม่ถูกต้อง" }, false, userId);
    return fail("User ID หรือ Password ไม่ถูกต้อง", 401);
  }
  throttle.recordSuccess(ip, userId);

  const [sessionToken, deviceToken] = await Promise.all([createSession(user), createDeviceToken(user)]);
  await logActivity(req, "Login", {}, true, user);

  const secure = process.env.NODE_ENV === "production";
  const res = NextResponse.json({ ok: true, user });
  res.cookies.set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  // ส่งเฉพาะตอนเรียก /api/auth/login · ไม่ลบตอน logout เพื่อให้เครื่องนี้ยังได้รับยกเว้นการล็อกระดับ User ID
  res.cookies.set(DEVICE_COOKIE, deviceToken, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/api/auth/login",
    maxAge: DEVICE_MAX_AGE,
  });
  return res;
}
