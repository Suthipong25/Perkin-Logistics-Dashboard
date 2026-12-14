/** POST /api/auth/logout → ลบ cookie session และบันทึก log */
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { logActivity } from "@/lib/activity-log";

export async function POST(req: NextRequest) {
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (user) await logActivity(req, "Logout", {}, true, user);
  // ส่งจากฟอร์ม HTML (หน้าไม่มีสิทธิ์) → กลับหน้า login · เรียกจาก fetch → ตอบ JSON
  const fromForm = (req.headers.get("accept") || "").includes("text/html");
  const res = fromForm
    ? NextResponse.redirect(new URL("/login", req.url), 303)
    : NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
