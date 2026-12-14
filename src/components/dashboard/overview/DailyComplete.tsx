"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, TrendingDown, TrendingUp } from "lucide-react";
import { fmtNum, SERVICES } from "@/lib/dashboard-helpers";
import { fmtDayShort, fmtMonthFull, shiftDay } from "@/lib/completion";

export interface DayStat {
  total: number;
  /** รหัสบริการ (SEA-IMP …) → จำนวน */
  byService: Record<string, number>;
  /** จำนวนงานที่ใช้วันที่ประมาณ (ไม่มี log) */
  estimated: number;
}

const SPARK_DAYS = 14;
const SERVICE_ORDER: string[] = SERVICES.map((s) => s.code);

/* ==========================================================================
 * การ์ด "ปิดงานวันนี้" (KPI ใบที่ 5)
 * ========================================================================== */
export function DailyCompleteCard({
  stats,
  today,
  selectedDay,
  onSelectDay,
  hint = "ชี้แท่งเพื่อดูรายวัน · คลิกเพื่อกรองตาราง",
}: {
  stats: Map<string, DayStat>;
  today: string;
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  /** ข้อความใต้การ์ดเมื่อไม่ได้ชี้แท่ง (บอกว่าคลิกแล้วเกิดอะไร) */
  hint?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);

  const days = useMemo(
    () => Array.from({ length: SPARK_DAYS }, (_, i) => shiftDay(today, i - (SPARK_DAYS - 1))),
    [today]
  );
  const count = (d: string) => stats.get(d)?.total ?? 0;
  const todayCount = count(today);
  const diff = todayCount - count(shiftDay(today, -1));
  const monthKey = today.slice(0, 7);
  let monthTotal = 0;
  stats.forEach((v, d) => {
    if (d.startsWith(monthKey) && d <= today) monthTotal += v.total;
  });
  const max = Math.max(1, ...days.map(count));
  const active = selectedDay === today;

  const tip = hover
    ? `${fmtDayShort(hover)}: ปิด ${fmtNum(count(hover))} งาน`
    : hint;

  return (
    <div
      className={`w-full bg-white rounded-xl p-5 shadow-xs flex flex-col justify-between card-hover-lift animate-fade-in-up [animation-delay:240ms] border-2 transition-[border-color,background-color] duration-150 ${
        active ? "border-emerald-600 bg-emerald-50/40" : "border-emerald-500/70 hover:border-emerald-600"
      }`}
    >
      <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
        <span>ปิดงานวันนี้ · {fmtDayShort(today)}</span>
        <span className="text-[11px] font-mono text-emerald-700 font-semibold">COMPLETED</span>
      </div>

      <div className="mt-2 flex items-end gap-4">
        <button
          type="button"
          aria-pressed={active}
          aria-label={`ปิดงานวันนี้ ${todayCount} งาน · ${hint}`}
          onClick={() => onSelectDay(active ? null : today)}
          className="shrink-0 text-left rounded-lg -m-1 p-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        >
          <div className="text-[38px] font-extrabold leading-tight tracking-tight num text-[#0c2340]">
            {fmtNum(todayCount)}
          </div>
          <div
            className={`text-xs font-semibold flex items-center gap-1 num ${
              diff > 0 ? "text-emerald-700" : diff < 0 ? "text-rose-600" : "text-slate-500"
            }`}
          >
            {diff > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : diff < 0 ? <TrendingDown className="w-3.5 h-3.5" /> : null}
            {diff === 0 ? "เท่าเมื่อวาน" : `${diff > 0 ? "+" : ""}${fmtNum(diff)} จากเมื่อวาน`}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5 num">เดือนนี้ {fmtNum(monthTotal)} งาน</div>
        </button>

        <div className="flex-1 min-w-0">
          <div className="flex items-end gap-[3px] h-[52px]" onMouseLeave={() => setHover(null)}>
            {days.map((d) => {
              const v = count(d);
              const isToday = d === today;
              const isSel = d === selectedDay;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={isSel}
                  aria-label={`${fmtDayShort(d)} ปิด ${v} งาน`}
                  onMouseEnter={() => setHover(d)}
                  onFocus={() => setHover(d)}
                  onBlur={() => setHover(null)}
                  onClick={() => onSelectDay(isSel ? null : d)}
                  className={`flex-1 rounded-t-[2px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
                    isSel ? "bg-[#0c2340]" : isToday ? "bg-emerald-700" : "bg-emerald-200 hover:bg-emerald-500"
                  }`}
                  style={{ height: `${Math.max(3, Math.round((v / max) * 52))}px` }}
                />
              );
            })}
          </div>
          <div className="flex justify-between text-[10px] text-slate-400 mt-1">
            <span>{fmtDayShort(days[0])}</span>
            <span>วันนี้</span>
          </div>
        </div>
      </div>

      <div className="mt-3 pt-2 border-t border-slate-100 text-[11px] text-slate-500 min-h-[16px] truncate">{tip}</div>
    </div>
  );
}

/* ==========================================================================
 * แผง "สรุป Job Complete รายวัน" (พับได้)
 * ========================================================================== */
const OPEN_KEY = "jobs.dailyComplete.open";

export function DailyCompletePanel({
  stats,
  today,
  selectedDay,
  onSelectDay,
  month,
  onMonthChange,
  minMonth,
}: {
  stats: Map<string, DayStat>;
  today: string;
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  /** เดือนที่แสดง (YYYY-MM) — ควบคุมจากภายนอก เพื่อให้ตรงกับแถบเดือนและการ์ดด้านบน */
  month: string;
  onMonthChange: (month: string) => void;
  /** เดือนแรกสุดที่เลื่อนย้อนไปได้ (YYYY-MM) */
  minMonth?: string;
}) {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    try {
      if (localStorage.getItem(OPEN_KEY) === "0") setOpen(false);
    } catch {
      /* ignore restricted storage */
    }
  }, []);
  const toggle = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? "0" : "1");
      } catch {
        /* ignore restricted storage */
      }
      return !o;
    });
  };

  const shiftMonth = (delta: number) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    onMonthChange(d.toISOString().slice(0, 7));
  };
  const isCurrentMonth = month >= today.slice(0, 7);
  const isFirstMonth = Boolean(minMonth) && month <= minMonth!;

  const rows = useMemo(() => {
    const [y, m] = month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const out: Array<{ day: string; stat: DayStat; cum: number }> = [];
    let cum = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const day = `${month}-${String(d).padStart(2, "0")}`;
      if (day > today) break;
      const stat = stats.get(day) ?? { total: 0, byService: {}, estimated: 0 };
      cum += stat.total;
      if (stat.total > 0 || day === today) out.push({ day, stat, cum });
    }
    return out.reverse();
  }, [stats, month, today]);

  const monthTotal = rows.length ? rows[0].cum : 0;

  return (
    <section className="bg-white rounded-[12px] border border-[#dce2e8] shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#073766]">
          <CalendarCheck className="w-4 h-4 text-emerald-700" />
          <span>สรุป Job Complete รายวัน</span>
          <span className="text-xs font-normal text-slate-500">· ตามตัวกรองบริการ / ลูกค้า / CS</span>
        </div>
        <div className="flex items-center gap-2">
          {open && (
            <div className="flex items-center gap-1 text-xs">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                disabled={isFirstMonth}
                aria-label="เดือนก่อนหน้า"
                className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="min-w-[120px] text-center font-semibold text-slate-700">
                {fmtMonthFull(month)} <span className="text-slate-400 font-normal num">({fmtNum(monthTotal)})</span>
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                disabled={isCurrentMonth}
                aria-label="เดือนถัดไป"
                className="h-7 w-7 inline-flex items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            className="h-7 px-2.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
          >
            {open ? "ย่อ" : "ดูรายวัน"}
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {open && (
        <>
          <div className="grid grid-cols-[110px_70px_minmax(0,1fr)] gap-3 px-4 py-2 bg-[#f8fafc] border-y border-[#dce2e8] text-[11px] font-semibold text-slate-500">
            <span>วันที่</span>
            <span>ปิดงาน</span>
            <span>แยกตามบริการ</span>
          </div>
          {rows.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">ยังไม่มีงานที่ปิดในเดือนนี้</div>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto divide-y divide-slate-100">
              {rows.map(({ day, stat }) => {
                const isSel = day === selectedDay;
                const allEstimated = stat.total > 0 && stat.estimated === stat.total;
                return (
                  <li key={day}>
                    <button
                      type="button"
                      onClick={() => onSelectDay(isSel ? null : day)}
                      aria-pressed={isSel}
                      className={`w-full grid grid-cols-[110px_70px_minmax(0,1fr)] gap-3 items-center px-4 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                        isSel ? "bg-emerald-50" : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 whitespace-nowrap text-slate-700">
                        {fmtDayShort(day)}
                        {day === today && (
                          <span className="text-[10px] font-semibold px-1.5 py-px rounded bg-emerald-100 text-emerald-800">วันนี้</span>
                        )}
                        {allEstimated && (
                          <span className="text-slate-400" title="วันที่ประมาณจากวันเคลียร์ (ไม่มี log)">≈</span>
                        )}
                      </span>
                      <span className="font-bold num text-[#0c2340]">{fmtNum(stat.total)}</span>
                      <span className="flex flex-wrap gap-1 min-w-0">
                        {[
                          ...SERVICE_ORDER.filter((c) => stat.byService[c]),
                          ...Object.keys(stat.byService).filter((c) => !SERVICE_ORDER.includes(c) && stat.byService[c]),
                        ].map((c) => (
                          <span key={c} className="text-[11px] font-mono px-1.5 py-px rounded bg-slate-100 text-slate-600 whitespace-nowrap num">
                            {c} {stat.byService[c]}
                          </span>
                        ))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="px-4 py-2 border-t border-slate-100 text-[11px] text-slate-400">
            ≈ = วันที่ประมาณจากวันเคลียร์ (ไม่มี log) · คลิกแถวเพื่อกรองตารางเฉพาะงานที่ปิดวันนั้น
          </div>
        </>
      )}
    </section>
  );
}
