/**
 * ทุกหน้าและทุก API ต้อง login ก่อน ยกเว้นหน้า /login, /api/auth/login และไฟล์ static
 * ไม่มี session → หน้าเว็บ redirect ไป /login · API ตอบ 401
 */
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { canAccessApi } from "@/lib/permissions";

// logout ต้องเรียกได้เสมอ เพื่อให้ลบ cookie ได้แม้ session หมดอายุแล้ว
const PUBLIC = ["/login", "/api/auth/login", "/api/auth/logout"];

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // ป้องกัน CSRF พื้นฐานสำหรับ mutating API requests: ถ้ามี Origin header ต้องตรงกับ origin ของระบบ
  if (pathname.startsWith("/api/") && MUTATING_METHODS.has(req.method)) {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) {
      return NextResponse.json({ ok: false, error: "ไม่อนุญาตให้ส่งคำขอข้ามโดเมน" }, { status: 403 });
    }
  }

  const user = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);

  if (PUBLIC.includes(pathname)) {
    // login อยู่แล้ว ไม่ต้องเห็นหน้า login อีก
    if (user && pathname === "/login") return NextResponse.redirect(new URL("/", req.url));
    return NextResponse.next();
  }
  if (user) {
    // สิทธิ์รายหน้าเช็กใน page.tsx · API เช็กที่นี่ (ไม่มีสิทธิ์ = 403)
    if (pathname.startsWith("/api/") && !canAccessApi(user, pathname)) {
      return NextResponse.json({ ok: false, error: "ไม่มีสิทธิ์เข้าถึงข้อมูลนี้" }, { status: 403 });
    }
    return NextResponse.next();
  }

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
