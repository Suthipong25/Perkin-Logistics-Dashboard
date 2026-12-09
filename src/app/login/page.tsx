"use client";

import { FormEvent, useState } from "react";
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Plane, ReceiptText, Ship, Truck, User } from "lucide-react";

/** กลับไปหน้าเดิมหลัง login — รับเฉพาะ path ภายในเว็บนี้ */
function nextPath() {
  const n = new URLSearchParams(window.location.search).get("next") || "/";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : "/";
}

const FEATURES = [
  { icon: Ship, title: "Sea & Air Freight", text: "ติดตามสถานะงานนำเข้า-ส่งออกทุก Job" },
  { icon: Truck, title: "Domestic Transport", text: "ตารางเดินรถและตู้คอนเทนเนอร์ในประเทศ" },
  { icon: ReceiptText, title: "SOA & Advances", text: "ยอด CN / DN และเงินทดรองจ่ายราย Agent" },
];

export default function LoginPage() {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, password }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || "เข้าสู่ระบบไม่สำเร็จ");
      window.location.replace(nextPath());
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const field =
    "mt-1.5 flex items-center gap-2.5 h-12 px-3.5 rounded-xl border bg-white transition-[border-color,box-shadow] duration-150 focus-within:border-[#f56a22] focus-within:shadow-[0_0_0_4px_rgba(245,106,34,0.14)]";
  const input = "flex-1 min-w-0 h-full text-[15px] text-[#102238] bg-transparent outline-none focus-visible:outline-none placeholder:text-slate-400";

  return (
    <main className="min-h-screen grid lg:grid-cols-[1.05fr_1fr] bg-[#f6f4f0]">
      {/* ---------- แผงแบรนด์ (จอใหญ่) ---------- */}
      <section className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#071a2f] text-white p-12 xl:p-14">
        {/* เส้นเส้นทางขนส่งตกแต่งพื้นหลัง */}
        <svg aria-hidden className="absolute inset-0 w-full h-full opacity-[0.16]" preserveAspectRatio="xMidYMid slice" viewBox="0 0 600 800">
          <defs>
            <pattern id="dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1.2" fill="#8fb0cc" />
            </pattern>
          </defs>
          <rect width="600" height="800" fill="url(#dots)" />
          <path d="M-20 620 C 140 520, 220 700, 360 560 S 560 380, 640 300" fill="none" stroke="#f56a22" strokeWidth="2" strokeDasharray="6 8" />
          <path d="M-20 300 C 120 360, 260 180, 420 260 S 600 200, 640 120" fill="none" stroke="#bed0df" strokeWidth="1.5" strokeDasharray="4 7" />
          <circle cx="360" cy="560" r="5" fill="#f56a22" />
          <circle cx="420" cy="260" r="4" fill="#bed0df" />
        </svg>
        <div aria-hidden className="absolute -right-32 -top-32 w-[420px] h-[420px] rounded-full bg-[#f56a22]/10 blur-3xl" />

        <div className="relative">
          <div className="inline-flex bg-white rounded-[10px] px-4 py-2 shadow-sm">
            <img src="/assets/perkin-logo.png" alt="Perkin Logistics" style={{ height: 34, width: "auto" }} />
          </div>
          <p className="mt-3 text-[12px] font-medium tracking-[0.08em] text-[#bed0df]">PERKIN LOGISTICS (THAILAND) CO.,LTD.</p>
        </div>

        <div className="relative max-w-[460px]">
          <p className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.14em] text-[#f56a22]">
            <Plane className="w-3.5 h-3.5" /> Operations Hub
          </p>
          <h2 className="heading-display mt-3 text-[38px] xl:text-[44px] leading-[1.1] font-bold">
            Shipment Control,
            <br />
            all in one place.
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-[#bed0df]">ศูนย์ควบคุมงานขนส่งและโลจิสติกส์ของทีม Perkin ดูสถานะงาน ยอดค้างชำระ และข้อมูลล่าสุดได้จากที่เดียว</p>

          <ul className="mt-9 space-y-4">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3.5">
                <span className="shrink-0 w-10 h-10 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center">
                  <Icon className="w-[18px] h-[18px] text-[#f56a22]" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{title}</span>
                  <span className="block text-[13px] text-[#9fb5c9]">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[12px] text-[#7f97ad]">© {new Date().getFullYear()} Perkin Logistics (Thailand) Co., Ltd.</p>
      </section>

      {/* ---------- ฟอร์ม ---------- */}
      <section className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-[400px]">
          {/* โลโก้บนจอเล็ก */}
          <div className="lg:hidden mb-8 flex flex-col items-center text-center">
            <div className="bg-white rounded-[10px] px-4 py-2 shadow-sm border border-slate-200/80">
              <img src="/assets/perkin-logo.png" alt="Perkin Logistics" style={{ height: 32, width: "auto" }} />
            </div>
            <p className="mt-2.5 text-[11.5px] font-medium tracking-[0.06em] text-slate-500">PERKIN LOGISTICS (THAILAND) CO.,LTD.</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(16,34,56,0.04),0_12px_32px_-12px_rgba(16,34,56,0.18)] p-7 sm:p-8">
            <h1 className="heading-display text-[26px] font-bold text-[#102238]">ยินดีต้อนรับ</h1>
            <p className="mt-1 text-sm text-slate-500">เข้าสู่ระบบเพื่อใช้งาน Operations &amp; Shipment Control Hub</p>

            <form onSubmit={submit} className="mt-7 space-y-5" noValidate>
              <label className="block">
                <span className="text-[13px] font-semibold text-[#334155]">User ID</span>
                <span className={`${field} ${error ? "border-rose-300" : "border-slate-200"}`}>
                  <User className="w-[18px] h-[18px] text-slate-400 shrink-0" />
                  <input
                    autoFocus
                    required
                    autoComplete="username"
                    placeholder="กรอก User ID"
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    className={input}
                  />
                </span>
              </label>

              <label className="block">
                <span className="text-[13px] font-semibold text-[#334155]">Password</span>
                <span className={`${field} ${error ? "border-rose-300" : "border-slate-200"}`}>
                  <Lock className="w-[18px] h-[18px] text-slate-400 shrink-0" />
                  <input
                    required
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="กรอกรหัสผ่าน"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={input}
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                    className="-mr-1.5 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {show ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                  </button>
                </span>
              </label>

              {error && (
                <p role="alert" className="flex items-start gap-2 text-[13px] font-medium text-[#b42318] bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" /> {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy || !userId.trim() || !password}
                className="group w-full h-12 rounded-xl bg-[#f56a22] hover:bg-[#e35b15] active:bg-[#cf5012] text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 shadow-[0_6px_16px_-6px_rgba(245,106,34,0.6)] transition-colors disabled:opacity-50 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer"
              >
                {busy ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" /> กำลังเข้าสู่ระบบ...
                  </>
                ) : (
                  <>
                    เข้าสู่ระบบ <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </form>
          </div>

          <p className="mt-6 text-center text-[12.5px] text-slate-500">ลืมรหัสผ่านหรือต้องการบัญชีใหม่ ติดต่อผู้ดูแลระบบ</p>
        </div>
      </section>
    </main>
  );
}
