"use client";

import React from "react";
import { fmtNum, fmtMonth } from "@/lib/dashboard-helpers";

export interface MatrixRow {
  key: string;
  name: string;
  code: string;
  color: string;
  total: number;
  booking: number;
  control: number;
  waiting: number;
  completed: number;
  cancelled?: number;
  inProgress?: number;
}

interface ServiceBreakdownProps {
  monthFilter: string;
  stats: {
    matrixTotals: {
      total: number;
      booking: number;
      control: number;
      waiting: number;
      completed: number;
      cancelled?: number;
    };
    matrixRows: MatrixRow[];
  };
}

export function ServiceBreakdown({ monthFilter, stats }: ServiceBreakdownProps) {
  return (
    <section className="bg-white rounded-xl border border-slate-200/90 flex flex-col shadow-xs overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-white">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-[16px] font-bold text-[#0c2340]">
              สัดส่วนบริการขนส่งสินค้า
            </h2>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200">
              6 บริการหลัก
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {monthFilter === "all"
              ? "สรุปภาพรวมครบ 12 เดือน (ชิปเมนต์หลักและงานรถขนส่งในประเทศ)"
              : `แสดงข้อมูลเฉพาะรอบเดือน ${fmtMonth(monthFilter)}`}
          </p>
        </div>

        <div className="text-right">
          <span className="font-extrabold font-mono text-[17px] text-[#0c2340] tabular-nums">
            {fmtNum(stats.matrixTotals.total)}
          </span>
          <span className="text-xs text-slate-500 ml-1">
            {monthFilter === "all" ? "รายการ" : "งาน"}
          </span>
        </div>
      </div>

      {/* Matrix Table View */}
        <div className="overflow-x-auto flex-1 flex flex-col justify-between">
          <table className="w-full border-collapse text-left text-[13px]">
            <thead>
              <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[12px] font-bold text-[#526275]">
                <th scope="col" className="py-2.5 px-4 font-semibold text-[#102238]">
                  ประเภทบริการ (Service)
                </th>
                <th scope="col" className="py-2.5 px-3 text-right font-bold text-[#102238]">
                  Total
                </th>
                <th scope="col" className="py-2.5 px-3 text-right font-bold text-[#6d28d9]">
                  Booking Request
                </th>
                <th scope="col" className="py-2.5 px-3 text-right font-bold text-[#0284c7]">
                  Job Control
                </th>
                <th scope="col" className="py-2.5 px-3 text-right font-bold text-[#c2410c]">
                  Job Waiting
                </th>
                <th scope="col" className="py-2.5 px-3 text-right font-bold text-[#0d7a5f]">
                  Job Complete
                </th>
                <th scope="col" className="py-2.5 px-4 text-right font-bold text-[#64748b]">
                  ยกเลิก
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf2f7]">
              {stats.matrixRows.map((row) => (
                <tr
                  key={row.key}
                  className="hover:bg-[#f1f5f9]/70 transition-colors duration-150"
                >
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="font-bold text-[#102238] text-[13.5px]">
                        {row.name}
                      </span>
                      <span className="font-mono text-[10.5px] px-1.5 py-0.2 rounded bg-slate-100 text-[#64748b] border border-slate-200">
                        {row.code}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span className="font-extrabold text-[15px] text-[#102238] font-mono tabular-nums">
                      {fmtNum(row.total)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-block min-w-[38px] text-center px-2 py-0.5 rounded-md font-bold text-[13px] font-mono tabular-nums ${
                        row.booking > 0
                          ? "bg-[#ede9fe] text-[#6d28d9] border border-[#ddd6fe]"
                          : "text-[#94a3b8]"
                      }`}
                    >
                      {fmtNum(row.booking)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-block min-w-[38px] text-center px-2 py-0.5 rounded-md font-bold text-[13px] font-mono tabular-nums ${
                        row.control > 0
                          ? "bg-[#e0f2fe] text-[#0369a1] border border-[#bae6fd]"
                          : "text-[#94a3b8]"
                      }`}
                    >
                      {fmtNum(row.control)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-block min-w-[38px] text-center px-2 py-0.5 rounded-md font-bold text-[13px] font-mono tabular-nums ${
                        row.waiting > 0
                          ? "bg-[#fff1e8] text-[#c2410c] border border-[#fed7aa]"
                          : "text-[#94a3b8]"
                      }`}
                    >
                      {fmtNum(row.waiting)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <span
                      className={`inline-block min-w-[38px] text-center px-2 py-0.5 rounded-md font-bold text-[13px] font-mono tabular-nums ${
                        row.completed > 0
                          ? "bg-[#e6f5f0] text-[#0d7a5f] border border-[#bbf0df]"
                          : "text-[#94a3b8]"
                      }`}
                    >
                      {fmtNum(row.completed)}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right whitespace-nowrap">
                    <span
                      className={`inline-block min-w-[38px] text-center px-2 py-0.5 rounded-md font-bold text-[13px] font-mono tabular-nums ${
                        (row.cancelled || 0) > 0
                          ? "bg-slate-100 text-[#475569] border border-slate-200"
                          : "text-[#94a3b8]"
                      }`}
                    >
                      {fmtNum(row.cancelled || 0)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#cbd5e1] bg-[#f8fafc] font-bold">
                <td className="py-3 px-4 text-[#102238] font-extrabold text-[13.5px]">
                  รวมทั้งหมด (Total)
                </td>
                <td className="py-3 px-3 text-right text-[#102238] font-extrabold text-[16px] font-mono tabular-nums">
                  {fmtNum(stats.matrixTotals.total)}
                </td>
                <td className="py-3 px-3 text-right font-extrabold text-[14px] font-mono tabular-nums text-[#6d28d9]">
                  {fmtNum(stats.matrixTotals.booking)}
                </td>
                <td className="py-3 px-3 text-right font-extrabold text-[14px] font-mono tabular-nums text-[#0284c7]">
                  {fmtNum(stats.matrixTotals.control)}
                </td>
                <td className="py-3 px-3 text-right font-extrabold text-[14px] font-mono tabular-nums text-[#c2410c]">
                  {fmtNum(stats.matrixTotals.waiting)}
                </td>
                <td className="py-3 px-3 text-right font-extrabold text-[14px] font-mono tabular-nums text-[#0d7a5f]">
                  {fmtNum(stats.matrixTotals.completed)}
                </td>
                <td className="py-3 px-4 text-right font-extrabold text-[14px] font-mono tabular-nums text-[#64748b]">
                  {fmtNum(stats.matrixTotals.cancelled || 0)}
                </td>
              </tr>
            </tfoot>
          </table>

          <div className="p-3 border-t border-[#dce2e8] bg-[#fafafa] flex flex-wrap items-center justify-between text-[11.5px] text-[#64748b]">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#8b5cf6] inline-block" />
              Booking: คำขอเปิดงาน/จองระวาง
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#0284c7] inline-block" />
              Control: กำลังดำเนินการ
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#f56a22] inline-block" />
              Waiting: รอเอกสารปล่อยสินค้า / ตรวจปล่อย รอเตรียมเอกสารวางบิล
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#0d7a5f] inline-block" />
              Complete: จัดส่งสำเร็จ/ปิดงาน
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#94a3b8] inline-block" />
              ยกเลิก: ยกเลิกงาน/ยกเลิกการใช้รถ
            </span>
          </div>
        </div>
    </section>
  );
}
