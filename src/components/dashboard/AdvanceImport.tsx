"use client";

/** ปุ่มอัปโหลด ADVANCE REPORT: พรีวิวก่อน → ผู้ใช้ยืนยัน → บันทึก */
import React, { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";
import type { AdvanceRecord } from "@/types/dashboard";
import { fmtNum } from "@/lib/dashboard-helpers";

type Brief = Pick<AdvanceRecord, "advNo" | "jobNo" | "customer" | "clearNo">;

interface Preview {
  summary: {
    total: number;
    uncleared: number;
    newUncleared: number;
    newCleared: number;
    movedToCleared: number;
    updated: number;
    skippedOlder: number;
    unchanged: number;
  };
  movedToCleared: Brief[];
  newRecords: Brief[];
}

interface Props {
  onImported: (advances: AdvanceRecord[]) => void;
  showToast: (msg: string) => void;
}

export default function AdvanceImport({ onImported, showToast }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => {
    setFile(null);
    setPreview(null);
  };

  const run = async (f: File, apply: boolean) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", f);
      if (apply) form.append("apply", "true");
      const res = await fetch("/api/advances", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (apply) {
        if (Array.isArray(data.advances)) onImported(data.advances);
        close();
        showToast("บันทึกเงินทดรองจ่ายแล้ว");
      } else {
        setFile(f);
        setPreview(data);
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const s = preview?.summary;
  const saveCount = s ? s.newUncleared + s.newCleared + s.movedToCleared + s.updated : 0;
  const lists: Array<[string, Brief[], number]> =
    preview && s
      ? [
          ["เปลี่ยนเป็นเคลียร์แล้ว", preview.movedToCleared, s.movedToCleared],
          ["รายการใหม่", preview.newRecords, s.newUncleared + s.newCleared],
        ]
      : [];

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".xls,.xlsx"
        className="hidden"
        aria-label="เลือกไฟล์ Advance Report"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) run(f, false);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="h-9 px-3 rounded-[6px] bg-[#071a2f] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#0c2340] disabled:opacity-60 cursor-pointer"
      >
        <UploadCloud className="w-4 h-4" />
        {busy && !preview ? "กำลังอ่านไฟล์..." : "อัปโหลด Advance Report"}
      </button>

      {preview && s && file && (
        <div
          className="w-full rounded-[8px] border border-[#c5cfd9] bg-[#f8fafc] p-4 text-[13px]"
          role="region"
          aria-label="ตรวจก่อนบันทึก"
        >
          <p className="font-bold text-[#102238]">ตรวจก่อนบันทึก: {file.name}</p>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[#526275] tabular-nums">
            <li>ในไฟล์ <b className="text-[#102238]">{fmtNum(s.total)}</b></li>
            <li>ใหม่ ยังไม่เคลียร์ <b className="text-[#b45309]">{fmtNum(s.newUncleared)}</b></li>
            <li>ใหม่ เคลียร์แล้ว <b className="text-[#0d7a5f]">{fmtNum(s.newCleared)}</b></li>
            <li>ยังไม่เคลียร์ → เคลียร์แล้ว <b className="text-[#0d7a5f]">{fmtNum(s.movedToCleared)}</b></li>
            <li>แก้ไขข้อมูล <b className="text-[#102238]">{fmtNum(s.updated)}</b></li>
            <li>เหมือนเดิม <b className="text-[#102238]">{fmtNum(s.unchanged)}</b></li>
          </ul>
          {s.uncleared === 0 && (
            <p className="mt-2 text-[#b45309]">
              ไฟล์นี้มีแต่รายการที่เคลียร์แล้ว ถ้าต้องการเห็นรายการที่ยังไม่เคลียร์ ให้ออกรายงานจาก FWD แบบรวมทุกสถานะ
            </p>
          )}
          {s.skippedOlder > 0 && (
            <p className="mt-2 text-[#b45309]">
              ข้าม {fmtNum(s.skippedOlder)} รายการที่ในระบบเคลียร์แล้วแต่ในไฟล์ยังไม่เคลียร์ (น่าจะเป็นไฟล์เก่า)
            </p>
          )}
          {lists.map(([title, list, count]) =>
            list.length === 0 ? null : (
              <div key={title} className="mt-3">
                <p className="font-semibold text-[#102238]">
                  {title}
                  {count > list.length && ` (แสดง ${list.length} จาก ${fmtNum(count)})`}
                </p>
                <ul className="mt-1 max-h-40 overflow-y-auto divide-y divide-[#e5e9ee]">
                  {list.map((r) => (
                    <li key={r.advNo} className="py-1 flex flex-wrap gap-x-4 text-[12.5px] text-[#526275]">
                      <span className="font-mono font-semibold text-[#073766]">{r.advNo}</span>
                      <span className="font-mono">{r.jobNo}</span>
                      <span>{r.customer}</span>
                      <span>{r.clearNo || "ยังไม่เคลียร์"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy || saveCount === 0}
              onClick={() => run(file, true)}
              className="h-9 px-4 rounded-[6px] bg-[#f56a22] text-white font-semibold disabled:opacity-50 cursor-pointer"
            >
              {busy ? "กำลังบันทึก..." : saveCount === 0 ? "ไม่มีอะไรต้องบันทึก" : `บันทึก ${fmtNum(saveCount)} รายการ`}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={close}
              className="h-9 px-4 rounded-[6px] border border-[#c5cfd9] bg-white cursor-pointer"
            >
              ยกเลิก
            </button>
          </div>
        </div>
      )}
    </>
  );
}
