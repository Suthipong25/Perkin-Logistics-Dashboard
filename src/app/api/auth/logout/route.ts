/** POST /api/auth/logout → ลบ cookie session และบันทึก log */
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { logActivity } from "@/lib/activity-log";

export async function POST(req: NextRequest) {
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (user) await logActivity(req, "Logout", {}, true, user);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
