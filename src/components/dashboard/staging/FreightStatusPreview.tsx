"use client";

import React from "react";
import type { FreightStatusChange } from "@/lib/freight-summary-import";

/** ผลอ่าน JOB SUBMITTED SUMMARY (.pdf) ที่รอยืนยัน */
export interface FreightPdfPreview {
  fileNames: string[];
  notes: string[];
  changes: FreightStatusChange[];
}

const statusLabel = (s: string) => s || "(ไม่มีสถานะ)";

/** ตารางตรวจสถานะงาน Freight ที่จะเปลี่ยนจาก PDF สรุปงาน ก่อนกดบันทึก */
export function FreightStatusPreview({
  preview,
  saving,
  onConfirm,
  onCancel,
}: {
  preview: FreightPdfPreview;
  saving: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { changes } = preview;
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs" aria-label="ตรวจสถานะงาน Freight จาก PDF">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-[#102238]">
            สถานะงาน Freight จาก PDF สรุปงาน · เปลี่ยน {changes.length} งาน
          </h3>
          <ul className="text-[12px] text-[#526275] mt-1 space-y-0.5">
            {preview.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving || changes.length === 0}
            className="h-9 px-3 rounded-lg bg-[#071a2f] text-white text-xs font-semibold hover:bg-[#0c2340] disabled:opacity-60 cursor-pointer"
          >
            {saving ? "กำลังบันทึก..." : `บันทึกสถานะ ${changes.length} งาน`}
          </button>
        </div>
      </div>

      {changes.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-[#526275]">สถานะใน PDF ตรงกับข้อมูลในระบบแล้ว ไม่มีอะไรต้องบันทึก</p>
      ) : (
        <div className="mt-3 overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left text-[12px] border-collapse min-w-[640px]">
            <thead className="text-[#526275] sticky top-0 bg-white">
              <tr className="border-b border-slate-200">
                <th className="py-1.5 pr-3 font-semibold">Job No</th>
                <th className="py-1.5 pr-3 font-semibold">ประเภท</th>
                <th className="py-1.5 pr-3 font-semibold">ลูกค้า</th>
                <th className="py-1.5 pr-3 font-semibold">สถานะเดิม</th>
                <th className="py-1.5 font-semibold">สถานะใหม่</th>
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.jobNo} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-mono text-[#073766]">{c.jobNo}</td>
                  <td className="py-1.5 pr-3">{c.mode}</td>
                  <td className="py-1.5 pr-3">{c.customer || "—"}</td>
                  <td className="py-1.5 pr-3 text-slate-500">{statusLabel(c.from)}</td>
                  <td className="py-1.5 font-semibold text-[#0d7a5f]">{statusLabel(c.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
