"use client";

/**
 * ============================================================================
 * COMPANY JOB VOLUME VIEW — จำนวนงานรายบริษัท (แสดงจำนวนงานเท่านั้น ไม่มีจำนวนเงิน)
 * ============================================================================
 * - ปริมาณงานรายเดือน เลือกดูทีละบริษัทได้ คลิกแท่งเพื่อกรองเป็นรายเดือน
 * - Top 10 บริษัทที่มีงานมากที่สุด (ทั้งปีหรือเฉพาะเดือน)
 * - คลิกบริษัทเพื่อดูรายการงานเรียงจากใหม่ไปเก่า
 * นับงานชิปปิ้ง (SH) และงาน Freight (SI/SE/AI/AE) ไม่รวมเที่ยวรถ
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, Building2, Trophy, X } from "lucide-react";
import { JobRecord } from "@/types/dashboard";
import { FREIGHT_ROW_PREFIX } from "@/lib/freight-parser";
import {
  fmtDate,
  fmtNum,
  getJobMonth,
  isValidIso,
  MONTHS,
  SERVICES,
  serviceMeta,
  statusMeta,
} from "@/lib/dashboard-helpers";

interface CompanyJobsViewProps {
  /** งานชุดเดียวกับหน้าภาพรวม (รวมงาน Freight และตัดเลขงานซ้ำแล้ว) */
  jobs: JobRecord[];
  onSelectJobNo: (jobNo: string, id?: string) => void;
  /** งาน Freight ไม่มีหน้ารายละเอียดชิปเมนต์ จึงเปิดในแท็บ AIR/OCEAN FREIGHT */
  onOpenFreight: (jobNo: string) => void;
}

interface CompanyAgg {
  key: string;
  name: string;
  byMonth: number[];
  jobs: JobRecord[];
}

const UNKNOWN = "__UNKNOWN__";
const LIST_LIMIT = 200;

const cleanName = (v?: string) => {
  const s = String(v || "").replace(/\s+/g, " ").trim();
  return s === "-" || s === "—" ? "" : s;
};
/** รวมชื่อที่ต่างกันแค่ช่องว่าง เครื่องหมาย หรือตัวพิมพ์ เช่น "CO., LTD." กับ "CO.,LTD" */
const companyKey = (s: string) => s.toUpperCase().replace(/[^A-Z0-9ก-๙]/g, "") || UNKNOWN;

const monthIndex = (j: JobRecord) => Number((getJobMonth(j) || "").slice(5, 7)) - 1;

/** วันที่ที่ใช้เรียงงานใหม่ → เก่า */
function jobSortDate(j: JobRecord): string {
  for (const d of [j.jobDate, j.etd, j.eta]) if (isValidIso(d)) return d.slice(0, 10);
  const m = getJobMonth(j);
  return m ? `${m}-01` : "";
}

export default function CompanyJobsView({ jobs, onSelectJobNo, onOpenFreight }: CompanyJobsViewProps) {
  const shipments = useMemo(() => jobs.filter((j) => j.service !== "Transport" && getJobMonth(j)), [jobs]);

  const years = useMemo(
    () => Array.from(new Set(shipments.map((j) => Number(getJobMonth(j)!.slice(0, 4))))).sort((a, b) => b - a),
    [shipments]
  );
  // ค่าเริ่มต้น = ปีปัจจุบัน (เวลาไทย) เพราะ ETA อาจเลยไปปีหน้า
  const thisYear = Number(new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 4));
  const [year, setYear] = useState<number>(thisYear);
  const activeYear = years.includes(year) ? year : years[0] ?? thisYear;

  const [month, setMonth] = useState<number | null>(null);
  const [service, setService] = useState("all");
  const [chartKey, setChartKey] = useState("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [rankMode, setRankMode] = useState<"top10" | "all">("top10");

  const companies = useMemo(() => {
    const map = new Map<string, CompanyAgg & { names: Map<string, number> }>();
    for (const j of shipments) {
      if (Number(getJobMonth(j)!.slice(0, 4)) !== activeYear) continue;
      if (service !== "all" && j.service !== service) continue;
      const raw = cleanName(j.customer) || cleanName(j.consignee);
      const key = companyKey(raw);
      let c = map.get(key);
      if (!c) {
        c = { key, name: "", byMonth: new Array(12).fill(0), jobs: [], names: new Map() };
        map.set(key, c);
      }
      c.names.set(raw, (c.names.get(raw) || 0) + 1);
      c.byMonth[monthIndex(j)]++;
      c.jobs.push(j);
    }
    return Array.from(map.values()).map(({ names, ...c }): CompanyAgg => ({
      ...c,
      // แสดงชื่อแบบที่ใช้บ่อยที่สุด
      name: c.key === UNKNOWN ? "ไม่ระบุชื่อบริษัท" : Array.from(names).sort((a, b) => b[1] - a[1])[0][0],
      jobs: c.jobs.sort(
        (a, b) => jobSortDate(b).localeCompare(jobSortDate(a)) || (b.jobNo || "").localeCompare(a.jobNo || "")
      ),
    }));
  }, [shipments, activeYear, service]);

  const countOf = (c: CompanyAgg) => (month === null ? c.jobs.length : c.byMonth[month]);
  const scoped = companies.filter((c) => countOf(c) > 0);
  const total = scoped.reduce((s, c) => s + countOf(c), 0);
  // งานที่ไม่มีชื่อลูกค้ายังนับในยอดรวม แต่ไม่นำมาจัดอันดับ
  const named = scoped
    .filter((c) => c.key !== UNKNOWN)
    .sort((a, b) => countOf(b) - countOf(a) || a.name.localeCompare(b.name, "en"));
  const unnamed = total - named.reduce((s, c) => s + countOf(c), 0);
  const top10 = named.slice(0, 10);
  const top10Max = Math.max(1, ...top10.map(countOf));
  const ranked = rankMode === "all" ? named : top10;
  const top10Share = total ? Math.round((top10.reduce((s, c) => s + countOf(c), 0) / total) * 100) : 0;

  const byMonth = MONTHS.map((_, i) => companies.reduce((s, c) => s + c.byMonth[i], 0));
  const activeMonths = byMonth.filter(Boolean).length;
  const yearTotal = byMonth.reduce((s, v) => s + v, 0);

  const chartCompany = companies.find((c) => c.key === chartKey);
  const chart = chartCompany ? chartCompany.byMonth : byMonth;
  const chartMax = Math.max(1, ...chart);
  const companyOptions = companies
    .filter((c) => c.key !== UNKNOWN)
    .sort((a, b) => b.jobs.length - a.jobs.length || a.name.localeCompare(b.name, "en"));

  const selected = openKey ? companies.find((c) => c.key === openKey) : undefined;
  const periodLabel = month === null ? `ปี ${activeYear}` : `${MONTHS[month]} ${activeYear}`;
  const selectCls =
    "h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 outline-none focus:border-[#073766] cursor-pointer";

  return (
    <div className="space-y-4">
      {/* ตัวกรอง */}
      <section className="flex flex-wrap items-center gap-2.5">
        <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs font-semibold bg-white">
          {(years.length ? years : [activeYear]).map((y) => (
            <button
              key={y}
              type="button"
              aria-pressed={activeYear === y}
              onClick={() => {
                setYear(y);
                setMonth(null);
              }}
              className={`px-3.5 h-9 border-l first:border-l-0 border-slate-200 cursor-pointer tabular-nums ${
                activeYear === y ? "bg-[#071a2f] text-white" : "text-slate-600 hover:bg-slate-50"
              }`}
            >
              {y}
            </button>
          ))}
        </div>
        <select
          aria-label="เลือกเดือน"
          value={month === null ? "all" : String(month)}
          onChange={(e) => setMonth(e.target.value === "all" ? null : Number(e.target.value))}
          className={selectCls}
        >
          <option value="all">ทั้งปี</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i}>
              {m} {activeYear}
            </option>
          ))}
        </select>
        <select
          aria-label="เลือกประเภทบริการ"
          value={service}
          onChange={(e) => setService(e.target.value)}
          className={selectCls}
        >
          <option value="all">ทุกบริการ</option>
          {SERVICES.filter((s) => s.key !== "Transport").map((s) => (
            <option key={s.key} value={s.key}>
              {s.name}
            </option>
          ))}
        </select>
      </section>

      {/* KPI */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Kpi
          label={`งานทั้งหมด · ${periodLabel}`}
          value={fmtNum(total)}
          sub={`จาก ${fmtNum(named.length)} บริษัท${unnamed ? ` · ไม่ระบุชื่อ ${fmtNum(unnamed)} งาน` : ""}`}
        />
        <Kpi
          label="บริษัทอันดับ 1"
          value={top10[0] ? fmtNum(countOf(top10[0])) : "—"}
          sub={top10[0]?.name || "ยังไม่มีข้อมูล"}
          accent
        />
        <Kpi label="สัดส่วน Top 10" value={`${top10Share}%`} sub="ของงานทั้งหมดในช่วงที่เลือก" />
        <Kpi
          label={`เฉลี่ยต่อเดือน · ปี ${activeYear}`}
          value={fmtNum(Math.round(yearTotal / Math.max(1, activeMonths)))}
          sub={`จาก ${activeMonths} เดือนที่มีงาน`}
        />
      </section>

      {/* ปริมาณงานรายเดือน */}
      <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-[#102238] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#f56a22]" /> ปริมาณงานรายเดือน · ปี {activeYear}
            <span className="font-medium text-slate-500 tabular-nums">
              {fmtNum(chart.reduce((s, v) => s + v, 0))} งาน
            </span>
          </h2>
          <select
            aria-label="เลือกบริษัทในกราฟ"
            value={chartCompany ? chartKey : "all"}
            onChange={(e) => setChartKey(e.target.value)}
            className={`${selectCls} w-full sm:w-[340px]`}
          >
            <option value="all">ทุกบริษัท</option>
            {companyOptions.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name} ({fmtNum(c.jobs.length)})
              </option>
            ))}
          </select>
        </div>
        <div className="mt-5 overflow-x-auto">
          <div className="grid grid-cols-12 gap-2 min-w-[600px]">
            {chart.map((v, i) => (
              <button
                key={MONTHS[i]}
                type="button"
                aria-pressed={month === i}
                aria-label={`${MONTHS[i]} ${activeYear}: ${v} งาน`}
                title="คลิกเพื่อดูเฉพาะเดือนนี้ คลิกซ้ำเพื่อกลับเป็นทั้งปี"
                onClick={() => setMonth(month === i ? null : i)}
                className="group flex flex-col items-center cursor-pointer rounded-lg hover:bg-slate-50 pt-1 pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766]"
              >
                <span className="h-[210px] w-full flex flex-col items-center justify-end border-b border-slate-300">
                  <span className="text-xs font-bold text-[#102238] tabular-nums mb-1">{fmtNum(v)}</span>
                  <span
                    className={`w-[46%] max-w-[40px] rounded-t ${
                      month === null || month === i ? "bg-[#2563eb]" : "bg-[#2563eb]/25"
                    }`}
                    style={{ height: v ? Math.max(3, (v / chartMax) * 180) : 0 }}
                  />
                </span>
                <span
                  className={`mt-2 text-xs ${month === i ? "font-bold text-[#102238]" : "font-medium text-slate-500"}`}
                >
                  {MONTHS[i]}
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* TOP 10 */}
      <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#102238] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-[#f56a22]" />
            {rankMode === "all" ? `ทุกบริษัท (${fmtNum(named.length)})` : "Top 10 บริษัท"} · {periodLabel}
          </h2>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label="จำนวนบริษัทที่แสดง">
            {(
              [
                ["top10", "Top 10"],
                ["all", `ทุกบริษัท (${fmtNum(named.length)})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={rankMode === k}
                onClick={() => setRankMode(k)}
                className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  rankMode === k ? "bg-[#0c2340] text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {ranked.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">ยังไม่มีข้อมูลงานในช่วงที่เลือก</p>
        ) : (
          <ol
            className={
              rankMode === "all"
                ? "grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-1 max-h-[560px] overflow-y-auto pr-1"
                : "grid grid-cols-1 lg:grid-cols-2 lg:grid-rows-5 lg:grid-flow-col gap-x-8 gap-y-1"
            }
          >
            {ranked.map((c, i) => (
              <li key={c.key} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setOpenKey(c.key)}
                  className="w-full text-left grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 rounded-lg hover:bg-slate-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766]"
                >
                  <span
                    className={`w-6 h-6 rounded-full grid place-items-center text-[11px] font-bold tabular-nums ${
                      i < 3 ? "bg-[#071a2f] text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-[#102238] truncate" title={c.name}>
                      {c.name}
                    </span>
                    <span className="mt-1 block h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <span
                        className="block h-full rounded-full bg-[#2563eb]"
                        style={{ width: `${(countOf(c) / top10Max) * 100}%` }}
                      />
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    <span className="block text-sm font-extrabold text-[#102238]">{fmtNum(countOf(c))}</span>
                    <span className="block text-[11px] text-slate-500">
                      {((countOf(c) / total) * 100).toFixed(1)}%
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
      <p className="text-xs text-slate-500">
        นับงานชิปปิ้ง (SH) และงาน Freight (SI/SE/AI/AE) ไม่รวมเที่ยวรถ งานที่มีทั้งสองบริการนับแยกกัน
      </p>

      {selected && (
        <CompanyPanel
          key={selected.key}
          company={selected}
          year={activeYear}
          month={month}
          onClose={() => setOpenKey(null)}
          onSelectJobNo={onSelectJobNo}
          onOpenFreight={onOpenFreight}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div
      className={`rounded-[12px] border px-4 py-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.05)] ${
        accent ? "bg-[#fff7f2] border-[#fbd3bd]" : "bg-white border-slate-200/90"
      }`}
    >
      <div className="text-[11.5px] font-semibold text-slate-500 truncate">{label}</div>
      <div className={`mt-1 text-[22px] font-bold tabular-nums ${accent ? "text-[#c2540f]" : "text-slate-900"}`}>
        {value}
      </div>
      <div className="text-[11.5px] text-slate-500 truncate" title={sub}>
        {sub}
      </div>
    </div>
  );
}

function CompanyPanel({
  company,
  year,
  month,
  onClose,
  onSelectJobNo,
  onOpenFreight,
}: Pick<CompanyJobsViewProps, "onSelectJobNo" | "onOpenFreight"> & {
  company: CompanyAgg;
  year: number;
  month: number | null;
  onClose: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const list = month === null ? company.jobs : company.jobs.filter((j) => monthIndex(j) === month);
  const visible = showAll ? list : list.slice(0, LIST_LIMIT);
  const max = Math.max(1, ...company.byMonth);

  // ปิดด้วย Escape (ยกเว้นตอนเปิดรายละเอียดงานซ้อนอยู่)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".animate-backdrop-in")) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // ใช้ Portal เพราะ wrapper ของหน้ามี transform ทำให้ position:fixed เพี้ยน
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" role="dialog" aria-modal="true" aria-label={company.name}>
      <button type="button" aria-label="ปิด" onClick={onClose} className="absolute inset-0 bg-[#071a2f]/40" />
      <aside className="relative w-full max-w-[520px] h-full bg-white shadow-2xl flex flex-col">
        <header className="p-5 border-b border-slate-200 flex items-start gap-3">
          <Building2 className="w-5 h-5 mt-0.5 text-[#f56a22] shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-[#102238] leading-snug">{company.name}</h3>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              ปี {year}: {fmtNum(company.jobs.length)} งาน
            </p>
          </div>
          <button
            type="button"
            autoFocus
            onClick={onClose}
            aria-label="ปิด"
            className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </header>

        <div className="p-5 border-b border-slate-200">
          <div className="text-xs font-semibold text-slate-600 mb-2">จำนวนงานต่อเดือน</div>
          <div className="grid grid-cols-12 gap-1 items-end h-[90px]">
            {company.byMonth.map((v, i) => (
              <div key={MONTHS[i]} className="flex flex-col items-center justify-end h-full gap-0.5">
                <span className="text-[10px] font-bold tabular-nums text-[#102238]">{v || ""}</span>
                <span
                  className={`w-full rounded-t ${month === null || month === i ? "bg-[#2563eb]" : "bg-[#2563eb]/25"}`}
                  style={{ height: v ? Math.max(3, (v / max) * 56) : 1 }}
                />
                <span className="text-[9.5px] text-slate-500">{MONTHS[i]}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 pt-4 pb-2 flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-600">
            รายการงาน (ใหม่ → เก่า){month !== null ? ` · ${MONTHS[month]} ${year}` : ""}
          </span>
          <span className="text-slate-500 tabular-nums">{fmtNum(list.length)} งาน</span>
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto px-3 pb-5">
          {visible.map((j, i) => {
            const st = statusMeta(j);
            const svc = serviceMeta(j.service);
            const isFreight = (j.id || "").startsWith(FREIGHT_ROW_PREFIX);
            return (
              <li key={j.id || `${j.jobNo}-${i}`}>
                <button
                  type="button"
                  onClick={() => (isFreight ? onOpenFreight(j.jobNo) : onSelectJobNo(j.jobNo, j.id))}
                  className="w-full text-left grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-2 py-2.5 rounded-lg hover:bg-slate-50 cursor-pointer border-b border-slate-100"
                >
                  <span className="min-w-0">
                    <span className="block font-mono text-[13px] font-bold text-[#102238]">{j.jobNo}</span>
                    <span className="block text-[11.5px] font-semibold" style={{ color: svc.color }}>
                      {isFreight ? j.serviceLabel : svc.name}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[11.5px] text-slate-600 whitespace-nowrap">{fmtDate(jobSortDate(j))}</span>
                    <span
                      className={`inline-block mt-0.5 px-2 py-px rounded-full border text-[10.5px] font-semibold ${st.badge}`}
                    >
                      {st.label}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="py-8 text-center text-sm text-slate-500">ไม่มีงานในช่วงที่เลือก</li>}
          {visible.length < list.length && (
            <li className="pt-3 text-center">
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                แสดงทั้งหมด {fmtNum(list.length)} งาน
              </button>
            </li>
          )}
        </ul>
      </aside>
    </div>,
    document.body
  );
}
