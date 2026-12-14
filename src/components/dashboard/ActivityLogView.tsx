"use client";

/**
 * ประวัติการใช้งาน — Login/Logout และการแก้ไขข้อมูล (จาก public.activity_log)
 * โหลด 500 รายการล่าสุดจาก /api/activity เมื่อเปิดหน้านี้
 */

import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ActivityRow } from "@/lib/activity-log";

const TIME = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "2-digit",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const detailText = (d: Record<string, unknown>) =>
  Object.entries(d)
    .filter(([k]) => k !== "error")
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
    .join(" · ");

export default function ActivityLogView() {
  const [rows, setRows] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [user, setUser] = useState("");
  const [action, setAction] = useState("");
  const [onlyFailed, setOnlyFailed] = useState(false);

  const load = async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const r = await fetch("/api/activity", { cache: "no-store", signal });
      const d = await r.json().catch(() => ({}));
      if (signal?.aborted) return;
      if (!r.ok || !d.ok) throw new Error(d.error || `โหลดประวัติไม่สำเร็จ (HTTP ${r.status})`);
      setRows(d.rows);
      setError("");
    } catch (err) {
      if (signal?.aborted) return;
      setError((err as Error).message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, []);

  const users = useMemo(() => Array.from(new Set(rows.map((r) => r.userId).filter(Boolean))).sort(), [rows]);
  const actions = useMemo(() => Array.from(new Set(rows.map((r) => r.action))).sort(), [rows]);
  const shown = rows.filter((r) => (!user || r.userId === user) && (!action || r.action === action) && (!onlyFailed || !r.ok));

  const select = "h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer";

  return (
    <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden">
      <div className="p-3 border-b border-slate-200 bg-[#fafbfc] flex flex-wrap items-center gap-2.5">
        <select aria-label="User" value={user} onChange={(e) => setUser(e.target.value)} className={select}>
          <option value="">ทุกผู้ใช้</option>
          {users.map((u) => (
            <option key={u} value={u}>{u}</option>
          ))}
        </select>
        <select aria-label="Action" value={action} onChange={(e) => setAction(e.target.value)} className={select}>
          <option value="">ทุกการกระทำ</option>
          {actions.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer">
          <input type="checkbox" checked={onlyFailed} onChange={(e) => setOnlyFailed(e.target.checked)} /> เฉพาะที่ไม่สำเร็จ
        </label>
        <button type="button" onClick={() => load()} disabled={loading} className="ml-auto h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /> รีเฟรช
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[900px]">
          <thead className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] text-slate-700">
            <tr className="whitespace-nowrap">
              {["เวลา", "ผู้ใช้", "การกระทำ", "ผล", "รายละเอียด", "IP"].map((h) => (
                <th key={h} className="px-3 py-3 font-bold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[12.5px]">
            {(loading && rows.length === 0) || error || shown.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-slate-500">
                  {loading && rows.length === 0 ? "กำลังโหลด..." : error || "ไม่พบรายการ"}
                </td>
              </tr>
            ) : (
              shown.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50 align-top">
                  <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-slate-600">{TIME.format(new Date(r.at))}</td>
                  <td className="px-3 py-2.5 font-semibold text-[#073766] whitespace-nowrap">{r.userId || "—"}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{r.action}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${r.ok ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200"}`}>
                      {r.ok ? "สำเร็จ" : "ไม่สำเร็จ"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 max-w-[520px] break-words">
                    {detailText(r.detail) || (r.ok ? "—" : "")}
                    {!r.ok && r.detail.error ? <div className="text-rose-700">{String(r.detail.error)}</div> : null}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11.5px] text-slate-500">{r.ip || "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="px-4 py-3 border-t border-slate-200 text-xs text-slate-600">
        แสดง {shown.length.toLocaleString()} จาก {rows.length.toLocaleString()} รายการล่าสุด · เก็บ Login/Logout, การอัปโหลดไฟล์ที่บันทึกจริง, การแก้ไข Job และการสร้างไฟล์สำรอง
      </p>
    </section>
  );
}
