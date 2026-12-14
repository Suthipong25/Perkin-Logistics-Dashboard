"use client";

/**
 * หน้า "เงินทดรองจ่าย" (Advances)
 * - useAdvancesView: state ตัวกรอง/เรียง/แบ่งหน้า + ยอดสรุป — เรียกจาก DashboardClient
 *   เพื่อให้ตัวกรองยังอยู่เมื่อสลับไปหน้าอื่นแล้วกลับมา (view ถูก remount ทุกครั้งที่เปลี่ยนหน้า)
 * - AdvancesView: แสดงผลอย่างเดียว รับผลจาก hook ผ่าน prop `view`
 */
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { AdvanceRecord } from "@/types/dashboard";
import { fmtDate, fmtNum } from "@/lib/dashboard-helpers";
import { withAdvanceState } from "@/lib/advance-parser";
import AdvanceImport from "./AdvanceImport";
import ColumnFilter, { countOptions, FilterDateRange, FilterOptions, FilterText, inRange, NO_RANGE } from "./ColumnFilter";

const fmtMoney = (n: number | null | undefined) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));

/** ตัวกรองบนหัวคอลัมน์ของหน้าเงินทดรองจ่าย */
const NO_ADV_FILTER = {
  advNo: "",
  jobNo: "",
  payTo: [] as string[],
  customer: [] as string[],
  advDate: NO_RANGE,
  clearDate: NO_RANGE,
};

export function useAdvancesView(advances: AdvanceRecord[]) {
  // ตัวกรองของหน้าเงินทดรองจ่าย (Advances)
  const [advQ, setAdvQ] = useState("");
  const [advState, setAdvState] = useState("all");
  const [advPage, setAdvPage] = useState(1);
  const [advFilter, setAdvFilter] = useState(NO_ADV_FILTER);
  const [advSortDir, setAdvSortDir] = useState<"asc" | "desc">("desc");
  const [advSortCol, setAdvSortCol] = useState<"advNo" | "status" | "amount">("advNo");
  const advPageSize = 50;

  // เคลียร์แล้ว = มี Clear No เท่านั้น (งานปิดแล้วแต่เงินยังไม่เคลียร์ ต้องยังเห็นอยู่)
  const advanceRows = useMemo(() => advances.map((r) => withAdvanceState(r)), [advances]);

  const advSummary = useMemo(() => {
    const sum = { all: advanceRows.length, uncleared: 0, overdue: 0, cleared: 0 };
    for (const r of advanceRows) {
      if (r.state === "cleared") sum.cleared += 1;
      else sum.uncleared += 1;
      if (r.state === "overdue") sum.overdue += 1;
    }
    return sum;
  }, [advanceRows]);

  // ยอดเงิน (บาท) ของแต่ละการ์ดสรุป
  const advAmount = useMemo(() => {
    const amt = { uncleared: 0, overdue: 0, cleared: 0 };
    for (const r of advanceRows) {
      const v = r.amount || 0;
      if (r.state === "cleared") amt.cleared += v;
      else amt.uncleared += v;
      if (r.state === "overdue") amt.overdue += v;
    }
    return amt;
  }, [advanceRows]);

  // ยอดที่ยังไม่เคลียร์จริง = Advance − Clear (คอลัมน์ DIFF ในรายงาน) ของรายการที่ยังไม่มี Clear No
  const advOutstanding = useMemo(() => {
    const out = { total: 0, pending: 0, overdue: 0 };
    for (const r of advanceRows) {
      if (r.state === "cleared") continue;
      const v = Math.max(0, (r.amount || 0) - (r.cleared || 0));
      out.total += v;
      out[r.state] += v;
    }
    return out;
  }, [advanceRows]);

  const { advPayToOptions, advCustomerOptions } = useMemo(
    () => ({
      advPayToOptions: countOptions(advanceRows.map((r) => r.payTo)),
      advCustomerOptions: countOptions(advanceRows.map((r) => r.customer)),
    }),
    [advanceRows]
  );
  const updateAdvFilter = (patch: Partial<typeof NO_ADV_FILTER>) => {
    setAdvFilter((p) => ({ ...p, ...patch }));
    setAdvPage(1);
  };
  const advColumnFiltered = JSON.stringify(advFilter) !== JSON.stringify(NO_ADV_FILTER);
  const hasAdvFilters = Boolean(advQ.trim()) || advState !== "all" || advColumnFiltered;

  const filteredAdvances = useMemo(() => {
    const advKey = advFilter.advNo.replace(/\s+/g, "").toUpperCase();
    const jobKey = advFilter.jobNo.replace(/\s+/g, "").toUpperCase();
    const trimmed = advQ.trim().toLowerCase();
    const compactLow = trimmed.replace(/\s+/g, "");
    return advanceRows
      .filter((r) => {
        if (advState === "uncleared" ? r.state === "cleared" : advState !== "all" && r.state !== advState) return false;
        if (advKey && !r.advNo.toUpperCase().includes(advKey)) return false;
        if (jobKey && ![r.jobNo, r.joinNo].some((v) => String(v || "").toUpperCase().includes(jobKey))) return false;
        if (advFilter.payTo.length > 0 && !advFilter.payTo.includes(r.payTo)) return false;
        if (advFilter.customer.length > 0 && !advFilter.customer.includes(r.customer)) return false;
        if (!inRange(r.advDate, advFilter.advDate) || !inRange(r.clearDate, advFilter.clearDate)) return false;
        if (trimmed) {
          return [
            r.advNo, r.jobNo, r.joinNo, r.obl, r.hbl,
            r.customer, r.payTo, r.clearNo, r.recPayDocNo, r.batchAdvNo, r.shipping,
          ].some((v) => {
            const str = String(v || "").toLowerCase();
            return str.includes(trimmed) || (compactLow.length >= 4 && str.replace(/\s+/g, "").includes(compactLow));
          });
        }
        return true;
      })
      .sort((a, b) => {
        const dir = advSortDir === "desc" ? -1 : 1;
        if (advSortCol === "status") {
          // เคลียร์แล้วถือว่าค้าง -1 วัน → อยู่ท้ายสุดเมื่อเรียงมากไปน้อย; วันเท่ากันเรียง Adv. No ใหม่สุดก่อน
          const ka = a.state === "cleared" ? -1 : a.ageDays;
          const kb = b.state === "cleared" ? -1 : b.ageDays;
          if (ka !== kb) return (ka - kb) * dir;
          return b.advNo.localeCompare(a.advNo);
        }
        if (advSortCol === "amount" && a.amount !== b.amount) return (a.amount - b.amount) * dir;
        return a.advNo.localeCompare(b.advNo) * dir;
      });
  }, [advanceRows, advState, advQ, advSortCol, advSortDir, advFilter]);
  const filteredAdvTotal = useMemo(
    () => filteredAdvances.reduce((s, r) => s + (r.amount || 0), 0),
    [filteredAdvances]
  );

  return {
    advanceRows,
    advQ,
    setAdvQ,
    advState,
    setAdvState,
    advPage,
    setAdvPage,
    advFilter,
    setAdvFilter,
    advSortDir,
    setAdvSortDir,
    advSortCol,
    setAdvSortCol,
    advPageSize,
    advSummary,
    advAmount,
    advOutstanding,
    advPayToOptions,
    advCustomerOptions,
    updateAdvFilter,
    advColumnFiltered,
    hasAdvFilters,
    filteredAdvances,
    filteredAdvTotal,
  };
}

export type AdvancesViewState = ReturnType<typeof useAdvancesView>;

interface AdvancesViewProps {
  view: AdvancesViewState;
  /** เลข Job ที่มีในทะเบียน — ใช้ตัดสินว่าคลิกเปิด Drawer ได้หรือไม่ */
  jobNoSet: Set<string>;
  onSelectJobNo: (jobNo: string) => void;
  onImported: (rows: AdvanceRecord[]) => void;
  showToast: (msg: string) => void;
}

export default function AdvancesView({ view, jobNoSet, onSelectJobNo, onImported, showToast }: AdvancesViewProps) {
  const {
    advQ,
    setAdvQ,
    advState,
    setAdvState,
    advPage,
    setAdvPage,
    advFilter,
    setAdvFilter,
    advSortDir,
    setAdvSortDir,
    advSortCol,
    setAdvSortCol,
    advPageSize,
    advSummary,
    advAmount,
    advOutstanding,
    advPayToOptions,
    advCustomerOptions,
    updateAdvFilter,
    advColumnFiltered,
    hasAdvFilters,
    filteredAdvances,
    filteredAdvTotal,
  } = view;
    const advTotalPages = Math.max(1, Math.ceil(filteredAdvances.length / advPageSize));
    const safeAdvPage = Math.min(advPage, advTotalPages);
    const pagedAdv = filteredAdvances.slice((safeAdvPage - 1) * advPageSize, safeAdvPage * advPageSize);

    return (
      <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* ยอดเงิน Advance ที่ยังค้าง (ยังไม่มี Clear No) */}
        <div className="bg-[#c9252d] text-white rounded-[12px] border border-[#a51d24] ring-2 ring-[#c9252d]/25 px-4 py-3.5 shadow-xs">
          <span className="block text-[12px] font-semibold text-white/90">
            ยอดที่ยังไม่เคลียร์ ({fmtNum(advSummary.uncleared)} รายการ)
          </span>
          <span className="block mt-1 text-[24px] font-extrabold tabular-nums">
            {fmtMoney(advOutstanding.total)} <span className="text-[13px] font-medium">บาท</span>
          </span>
          <span className="block mt-0.5 text-[12px] text-white/90 tabular-nums">
            ไม่เกิน 5 วัน {fmtMoney(advOutstanding.pending)} · เกิน 5 วัน {fmtMoney(advOutstanding.overdue)}
          </span>
        </div>
        {(
          [
            ["uncleared", "ยังไม่เคลียร์", "text-[#b45309]"],
            ["cleared", "เคลียร์แล้ว", "text-[#0d7a5f]"],
          ] as const
        ).map(([k, label, color]) => (
          <button
            key={k}
            type="button"
            aria-pressed={advState === k}
            onClick={() => {
              setAdvState(k);
              setAdvPage(1);
            }}
            className={`text-left bg-white rounded-[12px] border px-4 py-3.5 shadow-xs cursor-pointer hover:border-[#073766] ${
              advState === k ? "border-[#073766] ring-1 ring-[#073766]" : "border-[#dce2e8]"
            }`}
          >
            <span className="block text-[12px] font-semibold text-[#526275]">{label}</span>
            <span className={`block mt-1 text-[22px] font-bold tabular-nums ${color}`}>
              {fmtNum(advSummary[k])} <span className="text-[13px] font-medium">รายการ</span>
            </span>
            <span className="block mt-0.5 text-[13px] font-semibold tabular-nums text-[#102238]">
              {fmtMoney(advAmount[k])} <span className="font-medium text-[#526275]">บาท</span>
            </span>
          </button>
        ))}
      </div>
      <section className="bg-white rounded-[12px] border border-[#dce2e8] shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#dce2e8] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-[290px]">
              <Search className="w-4 h-4 text-[#6e7e91] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="ค้นหาตาม Adv No, Job No, ลูกค้า, ผู้รับเงิน หรือ Clear No"
                value={advQ}
                onChange={(e) => {
                  setAdvQ(e.target.value);
                  setAdvPage(1);
                }}
                placeholder="ค้นหา AV No, Job No, ลูกค้า, ผู้รับเงิน, CL No…"
                className="w-full h-9 pl-9 pr-3 rounded-[6px] border border-[#c5cfd9] text-[13px] outline-none focus:border-[#f56a22]"
              />
            </div>
            <div className="inline-flex rounded-[6px] border border-[#c5cfd9] overflow-hidden text-[12.5px] font-medium">
              {(
                [
                  ["all", "ทั้งหมด"],
                  ["uncleared", "ยังไม่เคลียร์"],
                  ["overdue", "เกิน 5 วัน"],
                  ["cleared", "เคลียร์แล้ว"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => {
                    setAdvState(k);
                    setAdvPage(1);
                  }}
                  className={`px-3 h-9 border-l first:border-l-0 border-[#dce2e8] cursor-pointer ${
                    advState === k
                      ? "bg-[#071a2f] text-white"
                      : "bg-white text-[#526275] hover:bg-slate-50"
                  }`}
                >
                  {label} <span className="tabular-nums opacity-70">{fmtNum(advSummary[k])}</span>
                </button>
              ))}
            </div>
            <span className="text-xs font-medium text-slate-500">
              พบ <strong className="text-slate-900 font-bold tabular-nums">{fmtNum(filteredAdvances.length)}</strong> รายการ
              {" · "}รวม{" "}
              <strong className="text-slate-900 font-bold tabular-nums">{fmtMoney(filteredAdvTotal)}</strong> บาท
            </span>
            {hasAdvFilters && (
              <button
                type="button"
                onClick={() => {
                  setAdvQ("");
                  setAdvState("all");
                  setAdvFilter(NO_ADV_FILTER);
                  setAdvPage(1);
                }}
                className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
              >
                ล้างตัวกรอง
              </button>
            )}
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              เรียงตาม:
              <select
                value={`${advSortCol}_${advSortDir}`}
                onChange={(e) => {
                  const [col, dir] = e.target.value.split("_") as ["advNo" | "status" | "amount", "asc" | "desc"];
                  setAdvSortCol(col);
                  setAdvSortDir(dir);
                  setAdvPage(1);
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer"
              >
                <option value="advNo_desc">ใหม่สุดก่อน (Adv. No)</option>
                <option value="advNo_asc">เก่าสุดก่อน (Adv. No)</option>
                <option value="status_desc">สถานะ: ค้างนานสุดก่อน (มาก→น้อย)</option>
                <option value="status_asc">สถานะ: ค้างน้อยสุดก่อน (น้อย→มาก)</option>
                <option value="amount_desc">ยอด Advance: มาก→น้อย</option>
                <option value="amount_asc">ยอด Advance: น้อย→มาก</option>
              </select>
            </label>
          </div>

          <AdvanceImport onImported={onImported} showToast={showToast} />
        </div>

        <div className="table-scroll">
          <table className="w-full text-left border-collapse min-w-[1280px]">
            <thead>
              <tr className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] font-bold text-slate-700 whitespace-nowrap">
                <th className="py-3.5 pl-4 pr-1 w-10 text-right text-slate-400">#</th>
                <th className="py-3.5 px-4">
                  <ColumnFilter
                    label="Adv. No"
                    active={Boolean(advFilter.advNo.trim())}
                    onClear={() => updateAdvFilter({ advNo: "" })}
                  >
                    <FilterText
                      value={advFilter.advNo}
                      onChange={(v) => updateAdvFilter({ advNo: v })}
                      placeholder="เลข AV เช่น AV2611"
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-3">
                  <ColumnFilter
                    label="Job No"
                    active={Boolean(advFilter.jobNo.trim())}
                    onClear={() => updateAdvFilter({ jobNo: "" })}
                  >
                    <FilterText
                      value={advFilter.jobNo}
                      onChange={(v) => updateAdvFilter({ jobNo: v })}
                      placeholder="เลขงานหรือเลข Join"
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-4">
                  <ColumnFilter
                    label="ผู้รับเงิน / Shipping (Pay To)"
                    active={advFilter.payTo.length > 0}
                    onClear={() => updateAdvFilter({ payTo: [] })}
                  >
                    <FilterOptions
                      searchable
                      options={advPayToOptions}
                      selected={advFilter.payTo}
                      onToggle={(k) =>
                        updateAdvFilter({
                          payTo: advFilter.payTo.includes(k)
                            ? advFilter.payTo.filter((x) => x !== k)
                            : [...advFilter.payTo, k],
                        })
                      }
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-4">
                  <ColumnFilter
                    label="ลูกค้า (Customer)"
                    active={advFilter.customer.length > 0}
                    onClear={() => updateAdvFilter({ customer: [] })}
                  >
                    <FilterOptions
                      searchable
                      options={advCustomerOptions}
                      selected={advFilter.customer}
                      onToggle={(k) =>
                        updateAdvFilter({
                          customer: advFilter.customer.includes(k)
                            ? advFilter.customer.filter((x) => x !== k)
                            : [...advFilter.customer, k],
                        })
                      }
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-3">
                  <ColumnFilter
                    label="วันที่เบิก"
                    active={Boolean(advFilter.advDate.from || advFilter.advDate.to)}
                    onClear={() => updateAdvFilter({ advDate: NO_RANGE })}
                  >
                    <FilterDateRange
                      from={advFilter.advDate.from}
                      to={advFilter.advDate.to}
                      onChange={(from, to) => updateAdvFilter({ advDate: { from, to } })}
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-3 text-right">ยอด Advance (บาท)</th>
                <th className="py-3.5 px-3">
                  <ColumnFilter
                    label="วันที่เคลียร์ / Clear No"
                    active={Boolean(advFilter.clearDate.from || advFilter.clearDate.to)}
                    onClear={() => updateAdvFilter({ clearDate: NO_RANGE })}
                  >
                    <FilterDateRange
                      from={advFilter.clearDate.from}
                      to={advFilter.clearDate.to}
                      onChange={(from, to) => updateAdvFilter({ clearDate: { from, to } })}
                    />
                  </ColumnFilter>
                </th>
                <th className="py-3.5 px-3">RV/AV &amp; Batch</th>
                <th className="py-3.5 px-3">
                  <ColumnFilter
                    label="สถานะ"
                    active={advState !== "all" || advSortCol === "status"}
                    onClear={() => {
                      setAdvState("all");
                      if (advSortCol === "status") {
                        setAdvSortCol("advNo");
                        setAdvSortDir("desc");
                      }
                      setAdvPage(1);
                    }}
                  >
                    <div className="flex gap-1 p-1 border-b border-slate-100" role="group" aria-label="เรียงสถานะ">
                      {([
                        ["desc", "มาก → น้อย"],
                        ["asc", "น้อย → มาก"],
                      ] as const).map(([dir, label]) => {
                        const on = advSortCol === "status" && advSortDir === dir;
                        return (
                          <button
                            key={dir}
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                              if (on) {
                                setAdvSortCol("advNo");
                                setAdvSortDir("desc");
                              } else {
                                setAdvSortCol("status");
                                setAdvSortDir(dir);
                              }
                              setAdvPage(1);
                            }}
                            className={`flex-1 px-2 py-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${
                              on ? "bg-[#0284c7] text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                            }`}
                            title="เรียงตามจำนวนวันค้างเคลียร์"
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                    <FilterOptions
                      single
                      options={[
                        { key: "uncleared", label: "ยังไม่เคลียร์", count: advSummary.uncleared },
                        { key: "overdue", label: "ยังไม่เคลียร์ เกิน 5 วัน", count: advSummary.overdue },
                        { key: "cleared", label: "เคลียร์แล้ว", count: advSummary.cleared },
                      ]}
                      selected={[advState]}
                      onToggle={(k) => {
                        setAdvState(advState === k ? "all" : k);
                        setAdvPage(1);
                      }}
                    />
                  </ColumnFilter>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dce2e8] text-[13px] tabular-nums">
              {pagedAdv.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-12 px-4 text-center text-[#526275]">
                    {!advQ.trim() && !advColumnFiltered && advSummary.uncleared === 0 && (advState === "uncleared" || advState === "overdue")
                      ? "ยังไม่มีรายการที่ยังไม่เคลียร์ในระบบ — อัปโหลด Advance Report ที่ออกแบบรวมทุกสถานะ เพื่อให้รายการเหล่านี้ขึ้น"
                      : "ไม่พบรายการที่ตรงกับเงื่อนไข"}
                  </td>
                </tr>
              )}
              {pagedAdv.map((r, i) => {
                return (
                  <tr
                    key={r.advNo}
                    tabIndex={0}
                    role="button"
                    aria-label={`เปิดดูงาน ${r.jobNo} ของเงินทดรองจ่าย ${r.advNo}`}
                    onClick={() => {
                      if (jobNoSet.has(r.jobNo)) {
                        onSelectJobNo(r.jobNo);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (jobNoSet.has(r.jobNo)) {
                          onSelectJobNo(r.jobNo);
                        }
                      }
                    }}
                    className="hover:bg-slate-50 cursor-pointer focus-visible:outline-none focus-visible:bg-slate-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#073766]"
                  >
                    <td className="py-3 pl-4 pr-1 w-10 text-right text-[12px] text-slate-400 tabular-nums select-none">{(safeAdvPage - 1) * advPageSize + i + 1}</td>
                    <td className="py-3 px-4 font-mono font-bold text-[#073766] whitespace-nowrap">
                      <div>{r.advNo}</div>
                      <div className="text-[10.5px] font-normal text-slate-400">
                        By: {r.shipping}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded border border-[#c5cfd9] bg-white font-semibold text-[#073766] whitespace-nowrap">
                        {r.jobNo}
                      </span>
                      {r.joinNo && (
                        <div className="text-[10.5px] text-slate-400 mt-0.5">
                          Join: {r.joinNo}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#102238] max-w-[230px]">
                      <div className="truncate" title={r.payTo}>{r.payTo}</div>
                      {(r.obl || r.hbl) && (
                        <div className="text-[10.5px] font-mono text-slate-400 truncate">
                          BL: {r.obl || r.hbl}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#526275] max-w-[220px] truncate" title={r.customer}>
                      {r.customer}
                    </td>
                    <td className="py-3 px-3 num text-[#526275] whitespace-nowrap">
                      {fmtDate(r.advDate)}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-[#102238] whitespace-nowrap">
                      {fmtMoney(r.amount)}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#102238] whitespace-nowrap">
                      <div className="font-semibold">{r.clearNo}</div>
                      {r.clearDate && (
                        <div className="text-[10.5px] text-slate-500">
                          {fmtDate(r.clearDate)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[#526275] whitespace-nowrap">
                      <div>{r.recPayDocNo || "—"}</div>
                      {r.batchAdvNo && (
                        <div className="text-[10.5px] text-[#0d7a5f]">
                          {r.batchAdvNo}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded whitespace-nowrap ${
                          r.state === "cleared"
                            ? "bg-[#e6f5f0] text-[#0d7a5f]"
                            : r.state === "overdue"
                            ? "bg-[#fdecec] text-[#c9252d]"
                            : "bg-[#fff1e8] text-[#b45309]"
                        }`}
                      >
                        {r.state === "cleared"
                          ? "เคลียร์แล้ว"
                          : r.state === "overdue"
                          ? `เกิน ${r.ageDays} วัน`
                          : `รอเคลียร์ (${r.ageDays} วัน)`}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-[#dce2e8] bg-[#f8fafc] flex items-center justify-between text-[13px] text-[#526275]">
          <span>
            หน้า <b className="text-[#102238]">{safeAdvPage}</b> จาก {advTotalPages} (ทั้งหมด {fmtNum(filteredAdvances.length)} รายการ)
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={safeAdvPage <= 1}
              onClick={() => setAdvPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-[#c5cfd9] bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            >
              ก่อนหน้า
            </button>
            <button
              type="button"
              disabled={safeAdvPage >= advTotalPages}
              onClick={() => setAdvPage((p) => Math.min(advTotalPages, p + 1))}
              className="px-3 py-1 rounded border border-[#c5cfd9] bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
            >
              ถัดไป
            </button>
          </div>
        </div>
      </section>
      </div>
    );
}
