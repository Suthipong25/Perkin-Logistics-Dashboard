"use client";

/**
 * โครงดรอปดาวน์แบบ Checklist: ปุ่มเปิด/ปิด + แผงลอย + ปิดเมื่อคลิกด้านนอกหรือกด Escape
 * เนื้อหาในแผง (ช่องค้นหา รายการ ปุ่มเลือกทั้งหมด) ส่งเข้ามาเป็น children เพราะแต่ละตัวกรองต่างกัน
 */
import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

const ACTIVE_TRIGGER = "border-[#0284c7] bg-[#f0f9ff] text-[#0369a1] font-semibold ring-1 ring-[#0284c7]";

interface ChecklistDropdownProps {
  /** ข้อความบนปุ่ม (เช่น "CS ทั้งหมด (12)" หรือ "เลือกแล้ว 3 บริษัท") */
  label: string;
  ariaLabel: string;
  /** มีการเลือกอยู่ → ปุ่มเป็นสีฟ้า */
  active: boolean;
  /** class เพิ่มของปุ่ม (ความกว้างสูงสุด, focus style) */
  triggerClassName?: string;
  /** class ของปุ่มเมื่อยังไม่เลือก (ต่อท้ายสีขอบ/พื้นหลังปกติ) */
  idleClassName?: string;
  /** class เพิ่มของแผง (ความกว้าง, สีตัวอักษร) */
  panelClassName?: string;
  children: React.ReactNode;
}

export default function ChecklistDropdown({
  label,
  ariaLabel,
  active,
  triggerClassName = "",
  idleClassName = "",
  panelClassName = "",
  children,
}: ChecklistDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        className={`h-9 px-3 rounded-lg border text-xs font-medium outline-none inline-flex items-center justify-between gap-2 transition-colors cursor-pointer ${triggerClassName} ${
          active ? ACTIVE_TRIGGER : `border-slate-200 bg-white text-slate-800 hover:border-slate-300 ${idleClassName}`
        }`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          className={`absolute left-0 top-full mt-1.5 z-50 max-w-[90vw] rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden ${panelClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
