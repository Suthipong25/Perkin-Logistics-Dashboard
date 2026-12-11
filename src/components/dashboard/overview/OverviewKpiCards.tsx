"use client";

import React from "react";
import { CheckCircle2 } from "lucide-react";
import { fmtNum, pct } from "@/lib/dashboard-helpers";

export interface SegmentStats {
  total: number;
  completed: number;
  open: number;
  booking: number;
  control: number;
  waiting: number;
  overdue: number | null;
}

const SEGMENTS = [
  { key: "shipment", label: "Shipment", color: "#073766" },
  { key: "transport", label: "Transport", color: "#d97706" },
  { key: "freight", label: "Freight", color: "#c07d53" },
] as const;

export type SegmentKey = (typeof SEGMENTS)[number]["key"];

/** แถวแยก 3 ส่วน (Shipment / Transport / Freight) ใต้ตัวเลขหลักของแต่ละกล่อง */
function SegmentRows({
  segments,
  render,
  only,
}: {
  segments: Partial<Record<SegmentKey, SegmentStats>>;
  render: (s: SegmentStats) => React.ReactNode;
  only?: readonly SegmentKey[];
}) {
  const list = SEGMENTS.filter((seg) => segments[seg.key] && (!only || only.includes(seg.key)));
  return (
    <ul className="mt-3 space-y-1">
      {list.map((seg) => (
        <li key={seg.key} className="flex items-center justify-between gap-2 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: seg.color }} />
            {seg.label}
          </span>
          <span className="num font-semibold text-slate-900">{render(segments[seg.key] as SegmentStats)}</span>
        </li>
      ))}
    </ul>
  );
}

interface OverviewKpiCardsProps {
  stats: {
    segments: Partial<Record<SegmentKey, SegmentStats>>;
    total: number;
    shipmentCount: number;
    transportCount: number;
    completed: number;
    open: number;
    bookingCount?: number;
    controlCount: number;
    waitingCount: number;
    overdue: number;
    totalWithTransport: number;
    services: Array<{
      key: string;
      name: string;
      color: string;
      total: number;
    }>;
  };
  onNavigateJobs: (overdueOnly?: boolean) => void;
  /** แสดงแถวแยกเฉพาะบางส่วน เช่น ["shipment"] ในหน้าทะเบียนชิปเมนต์ (ไม่ระบุ = ทั้ง 3 ส่วน) */
  segmentKeys?: readonly SegmentKey[];
  /** การ์ดใบที่ 5 (กว้างกว่า) เช่น "ปิดงานวันนี้" ในหน้าทะเบียนชิปเมนต์ */
  extra?: React.ReactNode;
}

export function OverviewKpiCards({ stats, onNavigateJobs, segmentKeys, extra }: OverviewKpiCardsProps) {
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
        extra ? "xl:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)]" : "xl:grid-cols-4"
      }`}
    >
      {/* KPI 1: ปริมาณชิปเมนต์รวม */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 card-hover-lift animate-fade-in-up">
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>ปริมาณชิปเมนต์รวม</span>
            <span className="text-[11px] font-mono text-slate-400">VOLUME</span>
          </div>
          <div className="mt-2 text-[38px] font-extrabold leading-tight tracking-tight num text-[#0c2340]">
            {fmtNum(stats.total)}
          </div>
          <SegmentRows
            segments={stats.segments}
            only={segmentKeys}
            render={(x) => (
              <>
                {fmtNum(x.total)}
                <span className="ml-1 font-normal text-slate-400">({pct(x.total, stats.total).toFixed(0)}%)</span>
              </>
            )}
          />
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="h-1.5 rounded-full bg-slate-100 flex overflow-hidden">
            {stats.services.map((s) => (
              <div
                key={s.key}
                style={{
                  width: `${pct(s.total, stats.totalWithTransport)}%`,
                  backgroundColor: s.color,
                }}
                className="transition-[width] duration-500 ease-out"
                title={`${s.name}: ${s.total} งาน`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* KPI 2: อัตราปิดงานสำเร็จ */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 card-hover-lift animate-fade-in-up [animation-delay:60ms]">
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>อัตราปิดงานสำเร็จ</span>
            <span className="text-[11px] font-mono text-emerald-700 font-semibold">
              DELIVERY
            </span>
          </div>
          <div className="mt-2 text-[38px] font-extrabold leading-tight tracking-tight num text-emerald-700">
            {pct(stats.completed, stats.total).toFixed(1)}
            <span className="text-xl ml-1 font-semibold text-slate-500">%</span>
          </div>
          <div className="mt-1 text-xs text-slate-600">
            ปิดงานสมบูรณ์แล้ว{" "}
            <strong className="text-slate-900 font-semibold">
              {fmtNum(stats.completed)}
            </strong>{" "}
            จาก {fmtNum(stats.total)} งาน
          </div>
          <SegmentRows
            segments={stats.segments}
            only={segmentKeys}
            render={(x) => (
              <>
                <span className="text-emerald-700">{pct(x.completed, x.total).toFixed(1)}%</span>
                <span className="ml-1 font-normal text-slate-400">
                  {fmtNum(x.completed)}/{fmtNum(x.total)}
                </span>
              </>
            )}
          />
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-emerald-600 rounded-full transition-[width] duration-500 ease-out"
              style={{ width: `${pct(stats.completed, stats.total)}%` }}
            />
          </div>
        </div>
      </div>

      {/* KPI 3: งานกำลังดำเนินการ */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 card-hover-lift animate-fade-in-up [animation-delay:120ms]">
        <div>
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>กำลังดำเนินการ</span>
            <span className="text-[11px] font-mono text-amber-700 font-semibold">
              ACTIVE
            </span>
          </div>
          <div className="mt-2 text-[38px] font-extrabold leading-tight tracking-tight num text-[#0c2340]">
            {fmtNum(stats.open)}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {stats.bookingCount !== undefined && stats.bookingCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-purple-50 border border-purple-200/80 text-purple-800 text-[11px] font-semibold">
                Booking: {stats.bookingCount}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200/80 text-blue-800 text-[11px] font-semibold">
              Control: {stats.controlCount}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-amber-800 text-[11px] font-semibold">
              Waiting: {stats.waitingCount}
            </span>
          </div>
          <SegmentRows
            segments={stats.segments}
            only={segmentKeys}
            render={(x) => (
              <>
                {fmtNum(x.open)}
                <span className="ml-1 font-normal text-slate-400">
                  {[x.booking && `B ${x.booking}`, x.control && `C ${x.control}`, x.waiting && `W ${x.waiting}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </>
            )}
          />
        </div>
        <div className="mt-4 pt-3 border-t border-slate-100">
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full bg-[#f56a22] rounded-full transition-[width] duration-500 ease-out"
              style={{ width: `${pct(stats.open, stats.total)}%` }}
            />
          </div>
        </div>
      </div>

      {/* KPI 4: งานเปิดที่เลยกำหนด ETD (Action Required) */}
      <div
        className={`rounded-xl p-5 shadow-xs flex flex-col justify-between card-hover-lift animate-fade-in-up [animation-delay:180ms] ${
          stats.overdue > 0
            ? "bg-rose-50/60 border border-rose-200 hover:border-rose-300"
            : "bg-white border border-slate-200/90 hover:border-slate-300"
        }`}
      >
        <div>
          <div className="flex items-center justify-between text-xs font-medium">
            <span
              className={
                stats.overdue > 0
                  ? "text-rose-900 font-semibold"
                  : "text-slate-500"
              }
            >
              งานเลยกำหนด ETD
            </span>
            <span
              className={`text-[11px] font-mono font-semibold ${
                stats.overdue > 0 ? "text-rose-700" : "text-slate-400"
              }`}
            >
              {stats.overdue > 0 ? "ATTENTION" : "CLEARED"}
            </span>
          </div>
          <div
            className={`mt-2 text-[38px] font-extrabold leading-tight tracking-tight num ${
              stats.overdue > 0 ? "text-rose-700" : "text-slate-800"
            }`}
          >
            {fmtNum(stats.overdue)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            {stats.overdue > 0 ? (
              <span>
                คิดเป็น{" "}
                <strong className="text-rose-700 font-bold">
                  {pct(stats.overdue, stats.open)}%
                </strong>{" "}
                ของงานเปิดอยู่
              </span>
            ) : (
              <span className="text-emerald-700 font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>กำหนดการเดินเรือ/ส่งมอบตรงเวลาทั้งหมด</span>
              </span>
            )}
          </div>
          <SegmentRows
            segments={stats.segments}
            only={segmentKeys}
            render={(x) =>
              x.overdue === null ? (
                <span className="font-normal text-slate-400" title="เที่ยวรถไม่มี ETD">—</span>
              ) : (
                <span className={x.overdue > 0 ? "text-rose-700" : "text-slate-500"}>{fmtNum(x.overdue)}</span>
              )
            }
          />
        </div>
        <div className="mt-4 pt-3 border-t border-slate-200/60 flex items-center justify-between">
          {stats.overdue > 0 ? (
            <button
              type="button"
              onClick={() => onNavigateJobs(true)}
              className="text-xs font-semibold text-rose-700 hover:text-rose-900 transition-colors cursor-pointer"
              aria-label="ดูตารางงานค้างที่เลยกำหนด"
            >
              ดูงานค้างทันที →
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">สถานะปกติ</span>
          )}
          <div className="w-16 h-1.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full rounded-full ${
                stats.overdue > 0 ? "bg-rose-600" : "bg-emerald-600"
              }`}
              style={{
                width: `${
                  stats.overdue > 0 ? pct(stats.overdue, stats.open) : 100
                }%`,
              }}
            />
          </div>
        </div>
      </div>
      {extra && <div className="sm:col-span-2 xl:col-span-1 min-w-0 flex">{extra}</div>}
    </div>
  );
}
