/**
 * ทุกหน้าและทุก API ต้อง login ก่อน ยกเว้นหน้า /login, /api/auth/login และไฟล์ static
 * ไม่มี session → หน้าเว็บ redirect ไป /login · API ตอบ 401
 */
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";

// logout ต้องเรียกได้เสมอ เพื่อให้ลบ cookie ได้แม้ session หมดอายุแล้ว
const PUBLIC = ["/login", "/api/auth/login", "/api/auth/logout"];

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (PUBLIC.includes(pathname)) {
    // login อยู่แล้ว ไม่ต้องเห็นหน้า login อีก
    if (user && pathname === "/login") return NextResponse.redirect(new URL("/", req.url));
    return NextResponse.next();
  }
  if (user) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "กรุณาเข้าสู่ระบบ" }, { status: 401 });
  }
  const url = new URL("/login", req.url);
  if (pathname !== "/" || search) url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // ไม่ตรวจไฟล์ build ของ Next, โลโก้ และฟอนต์
  matcher: ["/((?!_next/static|_next/image|favicon.ico|assets/|fonts/).*)"],
};
