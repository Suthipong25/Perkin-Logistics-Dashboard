"use client";

import React from "react";
import type { FreightStatusChange } from "@/lib/freight-summary-import";
import type { TripStatusChange } from "@/lib/transport-summary";

/** ผลอ่าน JOB SUBMITTED SUMMARY (.pdf) ที่รอยืนยัน */
export interface FreightPdfPreview {
  fileNames: string[];
  notes: string[];
  changes: FreightStatusChange[];
  /** เที่ยวรถที่สถานะบนหน้าจอจะเปลี่ยน (แผนก TRUCK) */
  tripChanges: TripStatusChange[];
  /** เที่ยวรถที่ต้องบันทึกสถานะ ERP (รวมที่หน้าจอไม่เปลี่ยน) */
  tripUpdates: { tripNo: string; transportNo: string; erpStatus: string }[];
}

const statusLabel = (s: string) => s || "(ไม่มีสถานะ)";

/** ตารางตรวจสถานะงาน Freight / เที่ยวรถ ที่จะเปลี่ยนจาก PDF สรุปงาน ก่อนกดบันทึก */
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
  const rows = [
    ...preview.changes.map((c) => ({ ...c, kind: c.mode as string })),
    ...preview.tripChanges.map((c) => ({ jobNo: c.tripNo, kind: "TRUCK", customer: c.customer, from: c.from, to: c.to })),
  ];
  const canSave = preview.changes.length > 0 || preview.tripUpdates.length > 0;
  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs" aria-label="ตรวจสถานะงานจาก PDF">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-bold text-[#102238]">
            สถานะงานจาก PDF สรุปงาน · เปลี่ยน {rows.length} งาน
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
            disabled={saving || !canSave}
            className="h-9 px-3 rounded-lg bg-[#071a2f] text-white text-xs font-semibold hover:bg-[#0c2340] disabled:opacity-60 cursor-pointer"
          >
            {saving ? "กำลังบันทึก..." : `บันทึกสถานะ ${rows.length} งาน`}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="mt-3 text-[12.5px] text-[#526275]">
          {canSave
            ? "สถานะบนหน้าจอไม่เปลี่ยน แต่มีสถานะ ERP ของเที่ยวรถที่ยังไม่ได้บันทึก"
            : "สถานะใน PDF ตรงกับข้อมูลในระบบแล้ว ไม่มีอะไรต้องบันทึก"}
        </p>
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
              {rows.map((c) => (
                <tr key={c.jobNo} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-mono text-[#073766]">{c.jobNo}</td>
                  <td className="py-1.5 pr-3">{c.kind}</td>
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
