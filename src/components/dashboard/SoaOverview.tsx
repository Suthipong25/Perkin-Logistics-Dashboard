"use client";

/**
 * SOA Overview — ยอด 12 เดือนของปีที่เลือก
 *   1) รวมทุกบริษัท: CN / DN / PAID / Total
 *   2) รายบริษัท: แต่ละบริษัทมี 4 แถวเหมือนข้อ 1 · เรียงตาม Total หรือชื่อบริษัท
 * Total = CN − PAID − DN (บวก = เรายังต้องจ่าย, ลบ = เรายังต้องรับ)
 */

import React from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { SoaMonthRow } from "@/lib/soa-parser";

export type OverviewSort = { key: "total" | "name"; dir: "asc" | "desc" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const OVERVIEW_ROWS: { id: keyof SoaMonthRow; label: string; hint: string }[] = [
  { id: "cn", label: "CN", hint: "เราเป็นหนี้เขา" },
  { id: "dn", label: "DN", hint: "ลูกค้าค้างชำระเรา (DB ในไฟล์)" },
  { id: "paid", label: "PAID", hint: "บวก = เราจ่าย CN · ลบ = รับชำระ DN" },
  { id: "total", label: "Total", hint: "CN − PAID − DN" },
];

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cell = (n: number) => (Math.abs(n) < 0.005 ? "—" : money(n));
const totalColor = (n: number) => (n > 0.004 ? "text-[#c9252d]" : n < -0.004 ? "text-[#0d7a5f]" : "text-slate-400");
const LABEL_COLOR: Record<string, string> = {
  cn: "text-rose-700",
  dn: "text-emerald-700",
  paid: "text-slate-600",
  total: "text-[#102238]",
};

function SortIcon({ sort, k }: { sort: OverviewSort; k: OverviewSort["key"] }) {
  return sort.key !== k ? (
    <ArrowUpDown className="w-3 h-3 text-slate-400" />
  ) : sort.dir === "asc" ? (
    <ArrowUp className="w-3 h-3" />
  ) : (
    <ArrowDown className="w-3 h-3" />
  );
}

export default function SoaOverview({
  year,
  years,
  onYear,
  all,
  agents,
  sort,
  onSort,
  onAgent,
  agentHeader,
}: {
  year: number;
  years: number[];
  onYear: (y: number) => void;
  all: SoaMonthRow;
  agents: { agent: string; row: SoaMonthRow }[];
  sort: OverviewSort;
  onSort: (s: OverviewSort) => void;
  onAgent: (name: string) => void;
  /** หัวคอลัมน์ Agent Name พร้อมเมนูเลือก/เรียงชื่อ */
  agentHeader: React.ReactNode;
}) {
  const sortBy = (key: OverviewSort["key"]) =>
    onSort({ key, dir: sort.key === key ? (sort.dir === "asc" ? "desc" : "asc") : key === "name" ? "asc" : "desc" });

  return (
    <div className="p-4 space-y-6">
      {/* 1) รวมทุกบริษัท */}
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-bold text-[#102238]">ยอดรวมทุกบริษัท ม.ค. – ธ.ค.</h3>
          <select
            aria-label="Year"
            value={year}
            onChange={(e) => onYear(Number(e.target.value))}
            className="h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer"
          >
            {years.map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <span className="text-[11.5px] text-slate-500">Total = CN − PAID − DN · <span className="text-[#c9252d]">บวก = เรายังต้องจ่าย</span> · <span className="text-[#0d7a5f]">ลบ = เรายังต้องรับ</span></span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse min-w-[1200px] text-[12px] tabular-nums">
            <MonthHead first="Type" />
            <tbody className="divide-y divide-slate-100">
              {OVERVIEW_ROWS.map((r) => (
                <MonthRow key={r.id} kind={r} values={all[r.id]} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2) รายบริษัท */}
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-bold text-[#102238]">รายบริษัท ม.ค. – ธ.ค. {year}</h3>
          <span className="text-[11.5px] text-slate-500">{agents.length} บริษัท · เรียงตาม</span>
          {(
            [
              ["total", "Total"],
              ["name", "ชื่อบริษัท"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={sort.key === k}
              onClick={() => sortBy(k)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ${
                sort.key === k ? "border-[#f56a22] bg-[#fff4ee] text-[#b4460f]" : "border-slate-200 bg-white text-slate-600"
              }`}
            >
              {label} <SortIcon sort={sort} k={k} />
              {sort.key === k && <span className="font-normal">{k === "name" ? (sort.dir === "asc" ? "A→Z" : "Z→A") : sort.dir === "desc" ? "มาก→น้อย" : "น้อย→มาก"}</span>}
            </button>
          ))}
        </div>
        <div className="overflow-auto max-h-[calc(100vh-180px)] rounded-lg border border-slate-200">
          <table className="w-full border-collapse min-w-[1400px] text-[12px] tabular-nums">
            <MonthHead
              first={agentHeader}
              second="Type"
              total={
                <button type="button" onClick={() => sortBy("total")} className="inline-flex items-center gap-1 cursor-pointer">
                  Total <SortIcon sort={sort} k="total" />
                </button>
              }
            />
            <tbody>
              {agents.length === 0 && (
                <tr>
                  <td colSpan={15} className="py-12 text-center text-slate-500">ไม่มีรายการในปี {year}</td>
                </tr>
              )}
              {agents.map(({ agent, row }) =>
                OVERVIEW_ROWS.map((r, i) => (
                  <MonthRow
                    key={`${agent}|${r.id}`}
                    kind={r}
                    values={row[r.id]}
                    lead={
                      i === 0 ? (
                        <td rowSpan={4} className="px-3 py-2 align-top border-r border-slate-100 max-w-[220px]">
                          <button type="button" onClick={() => onAgent(agent)} title="ดู Agent Statement" className="text-left font-semibold text-[#073766] hover:underline cursor-pointer">
                            {agent}
                          </button>
                        </td>
                      ) : null
                    }
                    groupEnd={r.id === "total"}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const STICKY = "sticky top-0 z-10 px-3 py-2.5 font-bold shadow-[inset_0_-1px_0_#e2e8f0]";

function MonthHead({ first, second, total = "Total" }: { first: React.ReactNode; second?: React.ReactNode; total?: React.ReactNode }) {
  return (
    <thead className="bg-[#f4f2ee] border-b border-slate-200 text-slate-700">
      <tr className="whitespace-nowrap">
        <th className={`${STICKY} bg-[#f4f2ee] text-left`}>{first}</th>
        {second && <th className={`${STICKY} bg-[#f4f2ee] text-left`}>{second}</th>}
        {MONTHS.map((m) => (
          <th key={m} className={`${STICKY} bg-[#f4f2ee] text-right`}>{m}</th>
        ))}
        <th className={`${STICKY} bg-[#ebe7e0] text-right`}>{total}</th>
      </tr>
    </thead>
  );
}

function MonthRow({
  kind,
  values,
  lead,
  groupEnd,
}: {
  kind: (typeof OVERVIEW_ROWS)[number];
  values: number[];
  lead?: React.ReactNode;
  groupEnd?: boolean;
}) {
  const isTotal = kind.id === "total";
  const isDn = kind.id === "dn";
  return (
    <tr className={`${isTotal ? "bg-slate-50 font-bold" : "hover:bg-slate-50"} ${groupEnd ? "border-b-2 border-slate-200" : "border-b border-slate-100"}`}>
      {lead}
      <td className={`px-3 py-2 font-bold whitespace-nowrap ${LABEL_COLOR[kind.id]}`} title={kind.hint}>{kind.label}</td>
      {values.map((v, i) => (
        <td
          key={i}
          className={`px-3 py-2 text-right whitespace-nowrap ${i === 12 ? "bg-[#f7f5f1] font-bold" : ""} ${isTotal ? totalColor(v) : Math.abs(v) < 0.005 ? "text-slate-300" : isDn ? "text-[#0d7a5f]" : ""}`}
        >
          {isDn && v > 0.004 ? `+${money(v)}` : cell(v)}
        </td>
      ))}
    </tr>
  );
}
