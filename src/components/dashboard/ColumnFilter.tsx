"use client";

/**
 * ตัวกรองบนหัวคอลัมน์ตาราง: คลิกหัวคอลัมน์เพื่อเปิดเมนูกรอง
 * เมนูใช้ Portal + position:fixed เพราะกรอบตารางเลื่อนแนวนอนได้ (overflow) จะตัดเมนูทิ้ง
 */
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Filter, Search } from "lucide-react";
import { fmtNum } from "@/lib/dashboard-helpers";

const MENU_WIDTH = 290;

interface ColumnFilterProps {
  label: string;
  active: boolean;
  onClear: () => void;
  children: React.ReactNode;
}

export default function ColumnFilter({ label, active, onClear, children }: ColumnFilterProps) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  /** วางเมนูใต้หัวคอลัมน์ โดยไม่ให้หลุดขอบจอ */
  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos({
      top: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - 160)),
      left: Math.max(8, Math.min(r.left, window.innerWidth - MENU_WIDTH - 8)),
    });
  };
  const toggle = () => (open ? setPos(null) : place());

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
    const inMenu = (t: EventTarget | null) => t instanceof Node && Boolean(menuRef.current?.contains(t));
    const onDown = (e: MouseEvent) => {
      if (!inMenu(e.target) && !btnRef.current?.contains(e.target as Node)) setPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPos(null);
      btnRef.current?.focus({ preventScroll: true });
    };
    // หน้าเลื่อนเองได้เมื่อกรองแล้วรายการสั้นลง → เมนูเลื่อนตามหัวคอลัมน์ ไม่ปิดระหว่างพิมพ์
    const onScroll = (e: Event) => {
      if (!inMenu(e.target)) place();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={`กรองตาม ${label}`}
        className={`inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-[#ea580c] ${
          active ? "text-[#c2410c]" : "text-slate-800"
        }`}
      >
        <span>{label}</span>
        <span
          className={`w-5 h-5 rounded grid place-items-center ${
            active ? "bg-[#ea580c] text-white" : open ? "bg-slate-200 text-slate-700" : "text-slate-400"
          }`}
        >
          <Filter className="w-3.5 h-3.5" />
        </span>
      </button>
      {pos &&
        createPortal(
          <div
            ref={menuRef}
            role="dialog"
            aria-label={`ตัวกรอง ${label}`}
            style={{ top: pos.top, left: pos.left, width: MENU_WIDTH }}
            className="fixed z-40 rounded-lg border border-slate-200 bg-white shadow-xl text-xs text-slate-700 overflow-hidden"
          >
            <div className="px-3 py-2 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <span className="font-semibold text-slate-600">กรองตาม {label}</span>
              {active && (
                <button
                  type="button"
                  onClick={onClear}
                  className="text-[#0284c7] hover:underline font-semibold cursor-pointer"
                >
                  ล้าง
                </button>
              )}
            </div>
            {children}
          </div>,
          document.body
        )}
    </>
  );
}

/** ช่องค้นหาเฉพาะคอลัมน์ */
export function FilterText({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative p-2">
      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-[18px] top-1/2 -translate-y-1/2" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full h-9 pl-9 pr-2.5 rounded-md border border-slate-200 bg-white outline-none focus:border-[#073766]"
      />
    </div>
  );
}

export interface FilterOption {
  key: string;
  label: string;
  count: number;
}

/** นับค่าที่ซ้ำกันเป็นตัวเลือก เรียงตามชื่อ (ข้ามค่าว่าง) */
export function countOptions(values: Array<string | null | undefined>): FilterOption[] {
  const counts = new Map<string, number>();
  for (const v of values) {
    const k = String(v || "").trim();
    if (k && k !== "—") counts.set(k, (counts.get(k) || 0) + 1);
  }
  return Array.from(counts, ([key, count]) => ({ key, label: key, count })).sort((a, b) =>
    a.label.localeCompare(b.label, "th")
  );
}

export interface DateRange {
  from: string;
  to: string;
}
export const NO_RANGE: DateRange = { from: "", to: "" };

/** อยู่ในช่วงวันที่หรือไม่ (ไม่เลือกช่วง = ผ่านทั้งหมด, เลือกช่วงแล้วไม่มีวันที่ = ไม่ผ่าน) */
export function inRange(value: string | null | undefined, r: DateRange): boolean {
  if (!r.from && !r.to) return true;
  const d = String(value || "").slice(0, 10);
  return Boolean(d) && (!r.from || d >= r.from) && (!r.to || d <= r.to);
}

/** รายการตัวเลือก: searchable = มีช่องค้นหาในรายการ, single = เลือกได้ทีละค่า */
export function FilterOptions({
  options,
  selected,
  onToggle,
  searchable = false,
  single = false,
}: {
  options: FilterOption[];
  selected: string[];
  onToggle: (key: string) => void;
  searchable?: boolean;
  single?: boolean;
}) {
  const [q, setQ] = useState("");
  const low = q.replace(/\s+/g, " ").trim().toLowerCase();
  const visible = low ? options.filter((o) => o.label.toLowerCase().includes(low)) : options;
  return (
    <>
      {searchable && <FilterText value={q} onChange={setQ} placeholder="ค้นหาในรายการ…" />}
      <div className="max-h-[280px] overflow-y-auto p-1" role="listbox" aria-multiselectable={!single}>
        {visible.map((o) => {
          const checked = selected.includes(o.key);
          return (
            <button
              key={o.key}
              type="button"
              role="option"
              aria-selected={checked}
              onClick={() => onToggle(o.key)}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-md text-left cursor-pointer ${
                checked ? "bg-[#f0f9ff] text-[#0369a1] font-semibold" : "hover:bg-slate-50"
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-4 h-4 border grid place-items-center shrink-0 ${single ? "rounded-full" : "rounded"} ${
                    checked ? "bg-[#0284c7] border-[#0284c7] text-white" : "border-slate-300 bg-white"
                  }`}
                >
                  {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                </span>
                <span className="truncate" title={o.label}>
                  {o.label}
                </span>
              </span>
              <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{fmtNum(o.count)}</span>
            </button>
          );
        })}
        {visible.length === 0 && <p className="px-2.5 py-4 text-center text-slate-500">ไม่พบในรายการ</p>}
      </div>
    </>
  );
}

/** ช่วงวันที่ (ISO yyyy-mm-dd; ว่าง = ไม่จำกัด) */
export function FilterDateRange({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const cls = "mt-1 w-full h-9 px-2 rounded-md border border-slate-200 bg-white outline-none focus:border-[#073766]";
  return (
    <div className="p-3 grid grid-cols-2 gap-2">
      <label className="font-medium">
        ตั้งแต่
        <input type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} className={cls} />
      </label>
      <label className="font-medium">
        ถึง
        <input type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} className={cls} />
      </label>
    </div>
  );
}
