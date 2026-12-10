"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — INLAND TRANSPORT TABLE
 * ============================================================================
 * ตารางบริหารจัดการเที่ยวรถขนส่งสินค้าในประเทศ (Inland Transport Fleet)
 * 
 * ความสามารถหลัก:
 * 1. ตรวจสอบสถานะการจัดส่งตู้คอนเทนเนอร์ 40' HQ/HC, 40' DC, 20' DC และรถบรรทุก 4/6 ล้อ
 * 2. แท็บจัดกลุ่มขนาดตู้ (Container Bucket Tabs) พร้อมแสดงจำนวนเที่ยวรถแบบไดนามิก
 * 3. ค้นหาด่วนตามรหัสเที่ยวรถ (TS NO), รหัสงาน (Job No), ลูกค้า หรือวันที่ส่งมอบ
 * 4. คลิกเปิดดูรายละเอียดชิปเมนต์หลัก (Main Job) เชื่อมต่อผ่าน Drawer ทันที
 * 5. ระบบแบ่งหน้าและปรับขนาดหน้า (Pagination: 25 / 50 / 100 / ทั้งหมด)
 * ============================================================================
 */

import React, { useState, useMemo, useRef, useEffect } from "react";
import { Search, ChevronDown, Check, X, Layers } from "lucide-react";
import ColumnFilter, { FilterDateRange, FilterOptions, FilterText } from "./ColumnFilter";
import { TransportRecord } from "@/types/dashboard";
import {
  fmtNum,
  classifyContainer,
  MONTH_FILTER_OPTIONS,
  transportStatus,
  transportDeliveryDate,
  TransportStatus,
} from "@/lib/dashboard-helpers";

/**
 * แยกองค์ประกอบรหัสเที่ยวรถ เช่น "TS26110012" -> { year: 26, month: 11, seq: 12 }
 */
function parseTripNo(tsNo: string | undefined) {
  const raw = String(tsNo || "").trim().toUpperCase();
  const m = raw.match(/^([A-Z]+)(\d{2})(\d{2})(\d+)$/);
  if (!m) {
    return { year: 0, month: 0, seq: 0, raw };
  }
  return {
    year: parseInt(m[2], 10),
    month: parseInt(m[3], 10),
    seq: parseInt(m[4], 10),
    raw,
  };
}

/**
 * ดึงรหัสเดือน (YYYY-MM) จากเที่ยวรถ (ยึดจากรหัส TSYYMMxxxx เป็นหลัก หรือวันที่ส่งมอบ/รับตู้)
 */
function getTripMonth(r: TransportRecord): string | null {
  const p = parseTripNo(r.transportNo || r.tripNo);
  if (p.year >= 20 && p.month >= 1 && p.month <= 12) {
    return `20${String(p.year).padStart(2, "0")}-${String(p.month).padStart(2, "0")}`;
  }
  const d = String(r.deliver || r.deliverDate || r.pickupDate || "").trim();
  if (/^\d{4}-\d{2}/.test(d)) return d.slice(0, 7);
  return null;
}

const TRIP_STATUS: { key: TransportStatus; label: string }[] = [
  { key: "Booking", label: "Booking · ก่อนวันส่ง" },
  { key: "Control", label: "Control · ถึงวันส่ง" },
  { key: "Complete", label: "Complete · ออก INV แล้ว" },
  { key: "Cancelled", label: "ยกเลิก" },
];

const STATUS_STYLE: Record<TransportStatus, { badge: string; dot: string }> = {
  Booking: { badge: "bg-amber-50 text-amber-800 border-amber-200/80", dot: "bg-amber-500" },
  Control: { badge: "bg-blue-50 text-blue-700 border-blue-200/80", dot: "bg-blue-600" },
  Complete: { badge: "bg-emerald-50 text-emerald-800 border-emerald-200/80", dot: "bg-emerald-600" },
  Cancelled: { badge: "bg-rose-50 text-rose-700 border-rose-200/80", dot: "bg-rose-600" },
};

const dash = <span className="text-slate-300 font-mono">—</span>;

/* ============================================================================
 * PROPS INTERFACE
 * ============================================================================ */
export interface TransportTableProps {
  /** รายการเที่ยวรถขนส่งทั้งหมดจากชีต TRANSPORT ใน Excel */
  transport: TransportRecord[];
  /** ฟังก์ชันเปิดดูรายละเอียดงานหลักของเที่ยวรถนี้ */
  onSelectJobNo: (jobNo: string) => void;
}

export default function TransportTable({
  transport,
  onSelectJobNo,
}: TransportTableProps) {
  /* ==========================================================================
   * 1. LOCAL FILTER STATE
   * ========================================================================== */
  // คำค้นหาในตารางขนส่ง
  const [transQ, setTransQ] = useState("");
  // แท็บประเภทตู้คอนเทนเนอร์ที่เลือก ("all", "40' HQ/HC", "40' DC", "20' DC", "รถบรรทุก 4/6 ล้อ")
  const [transBucket, setTransBucket] = useState("all");
  // กรองตามเดือนแบบ Checklist (เลือกได้หลายเดือน; ว่าง = ทุกเดือน)
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [monthDropdownOpen, setMonthDropdownOpen] = useState(false);
  const monthDropdownRef = useRef<HTMLDivElement>(null);
  // หน้าปัจจุบัน
  const [transPage, setTransPage] = useState(1);
  // ขนาดต่อหน้า (-1 หมายถึงแสดงทั้งหมด)
  const [transPageSize, setTransPageSize] = useState<number>(25);
  // ตัวกรองจากหัวคอลัมน์: รหัสเที่ยวรถ, สถานะ, ช่วงวันที่ส่งมอบ
  const [tsFilter, setTsFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [deliver, setDeliver] = useState({ from: "", to: "" });
  // การเรียงลำดับ เลือกจากช่อง "เรียงตาม" (หัวคอลัมน์ใช้กรอง)
  const [sortCol, setSortCol] = useState<"tsNo" | "deliverDate" | "customer">("tsNo");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  const hasActiveFilters =
    Boolean(transQ.trim()) ||
    transBucket !== "all" ||
    selectedMonths.length > 0 ||
    Boolean(tsFilter.trim()) ||
    statusFilter.length > 0 ||
    Boolean(deliver.from || deliver.to);

  const clearAllFilters = () => {
    setTransQ("");
    setTransBucket("all");
    setSelectedMonths([]);
    setTsFilter("");
    setStatusFilter([]);
    setDeliver({ from: "", to: "" });
    setTransPage(1);
  };

  useEffect(() => {
    if (!monthDropdownOpen) return;
    function handleOutside(e: MouseEvent) {
      if (monthDropdownRef.current && !monthDropdownRef.current.contains(e.target as Node)) {
        setMonthDropdownOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMonthDropdownOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [monthDropdownOpen]);

  const toggleMonth = (key: string) => {
    setSelectedMonths((prev) =>
      prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]
    );
    setTransPage(1);
  };

  const monthOptions = useMemo(() => {
    let baseList = transport;
    if (transBucket !== "all") {
      const target = transBucket === "LCL โกดัง" ? "รถบรรทุก 4/6 ล้อ" : transBucket;
      baseList = baseList.filter((r) => classifyContainer(r.container) === target);
    }
    const counts = new Map<string, number>();
    for (const r of baseList) {
      const m = getTripMonth(r);
      if (m) counts.set(m, (counts.get(m) || 0) + 1);
    }
    return MONTH_FILTER_OPTIONS.filter((m) => m.key !== "all").map((m) => ({
      ...m,
      count: counts.get(m.key) || 0,
    }));
  }, [transport, transBucket]);

  /* ==========================================================================
   * 2. FILTERED TRANSPORT RECORDS (MEMOIZED)
   * กรองข้อมูลเที่ยวรถตามเดือน แท็บขนาดตู้ และคำค้นหา พร้อมเรียงลำดับตามคอลัมน์ที่เลือก
   * ========================================================================== */
  // ทุกตัวกรองยกเว้นสถานะ (ใช้นับจำนวนในตัวกรองสถานะด้วย)
  const beforeStatus = useMemo(() => {
    const trimmedQ = transQ.trim();
    const low = trimmedQ.toLowerCase();
    const compactLow = low.replace(/\s+/g, "");
    const mSet = selectedMonths.length > 0 ? new Set(selectedMonths) : null;

    const tsKey = tsFilter.replace(/\s+/g, "").toUpperCase();

    return transport.filter((r) => {
      // ตัวกรองหัวคอลัมน์: รหัสเที่ยวรถ และช่วงวันที่ส่งมอบ
      if (tsKey && !String(r.transportNo || r.tripNo || "").toUpperCase().includes(tsKey)) return false;
      if (deliver.from || deliver.to) {
        const d = String(r.deliveryActualDate || "").slice(0, 10);
        if (!d || (deliver.from && d < deliver.from) || (deliver.to && d > deliver.to)) return false;
      }

      // 2.0 กรองตามเดือน
      if (mSet && !mSet.has(getTripMonth(r) || "")) return false;

      // 2.1 กรองตามประเภทตู้
      if (transBucket !== "all") {
        const target = transBucket === "LCL โกดัง" ? "รถบรรทุก 4/6 ล้อ" : transBucket;
        if (classifyContainer(r.container) !== target) return false;
      }

      // 2.2 กรองคำค้นหา
      if (trimmedQ) {
        return [
          r.transportNo,
          r.tripNo,
          r.jobNo,
          r.joinNo,
          r.invoiceNo,
          r.deliveryBy,
          r.customer,
          r.container,
          r.truckType,
          r.status,
          r.deliver,
          r.pod,
          r.driver,
          r.driverName,
          r.transporter,
          r.plateNo,
          r.pickupLocation,
          r.deliveryLocation,
          r.returnDepot,
        ].some((v) => {
          const str = String(v || "").toLowerCase();
          return (
            str.includes(low) ||
            (compactLow.length >= 4 && str.replace(/\s+/g, "").includes(compactLow))
          );
        });
      }
      return true;
    });
  }, [transport, selectedMonths, transBucket, transQ, tsFilter, deliver]);

  const statusOptions = useMemo(
    () => TRIP_STATUS.map((s) => ({ ...s, count: beforeStatus.filter((r) => transportStatus(r) === s.key).length })),
    [beforeStatus]
  );

  const filteredTransport = useMemo(() => {
    const list =
      statusFilter.length > 0 ? beforeStatus.filter((r) => statusFilter.includes(transportStatus(r))) : [...beforeStatus];

    const dir = sortDir === "asc" ? 1 : -1;
    const compareTripNo = (a: TransportRecord, b: TransportRecord, d: number) => {
      const pa = parseTripNo(a.transportNo || a.tripNo);
      const pb = parseTripNo(b.transportNo || b.tripNo);
      if (pa.year !== pb.year) return (pa.year - pb.year) * d;
      if (pa.month !== pb.month) return (pa.month - pb.month) * d;
      if (pa.seq !== pb.seq) return (pa.seq - pb.seq) * d;
      return pa.raw.localeCompare(pb.raw) * d;
    };

    list.sort((a, b) => {
      if (sortCol === "deliverDate") {
        const da = String(a.deliveryActualDate || transportDeliveryDate(a)).trim();
        const db = String(b.deliveryActualDate || transportDeliveryDate(b)).trim();
        if (da !== db) {
          if (!da) return 1;
          if (!db) return -1;
          return da.localeCompare(db) * dir;
        }
        return compareTripNo(a, b, -1);
      }
      if (sortCol === "customer") {
        const ca = String(a.customer || "").trim();
        const cb = String(b.customer || "").trim();
        if (ca !== cb) {
          if (!ca || ca === "—") return 1;
          if (!cb || cb === "—") return -1;
          return ca.localeCompare(cb, "th") * dir;
        }
        return compareTripNo(a, b, -1);
      }
      return compareTripNo(a, b, dir);
    });

    return list;
  }, [beforeStatus, statusFilter, sortCol, sortDir]);

  // คำนวณจำนวนหน้าทั้งหมด
  const transTotalPages =
    transPageSize === -1
      ? 1
      : Math.max(1, Math.ceil(filteredTransport.length / transPageSize));

  // ตัดข้อมูลเฉพาะหน้าที่กำลังแสดง
  const pagedTransport = useMemo(() => {
    if (transPageSize === -1) return filteredTransport;
    const start = (transPage - 1) * transPageSize;
    return filteredTransport.slice(start, start + transPageSize);
  }, [filteredTransport, transPage, transPageSize]);

  // สรุปยอดตามขนาดตู้คอนเทนเนอร์สำหรับแสดงตัวเลขบนแท็บ (ตามเดือนที่เลือก)
  const bucketCounts = useMemo(() => {
    const mSet = selectedMonths.length > 0 ? new Set(selectedMonths) : null;
    const base = mSet ? transport.filter((r) => mSet.has(getTripMonth(r) || "")) : transport;
    const counts: Record<string, number> = {
      all: base.length,
      "40' HQ/HC": 0,
      "40' DC": 0,
      "20' DC": 0,
      "รถบรรทุก 4/6 ล้อ": 0,
    };
    for (const r of base) {
      const b = classifyContainer(r.container);
      counts[b] = (counts[b] || 0) + 1;
    }
    return counts;
  }, [transport, selectedMonths]);

  /* ==========================================================================
   * 3. RENDER UI
   * ========================================================================== */
  return (
    <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden">
      {/* --------------------------------------------------------------------
       * TOOLBAR: ค้นหา และแท็บประเภทตู้คอนเทนเนอร์
       * -------------------------------------------------------------------- */}
      <div className="p-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-[#fafbfc]">
        <div className="flex flex-wrap items-center gap-3">
          {/* ช่องค้นหาด่วน */}
          <div className="relative w-full sm:w-[260px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="ค้นหาตาม Job No, Join No, Inv No หรือชื่อลูกค้า"
              value={transQ}
              onChange={(e) => {
                setTransQ(e.target.value);
                setTransPage(1);
              }}
              placeholder="ค้นหา Job No, Join No, Inv No, ลูกค้า..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#073766] focus:ring-2 focus:ring-[#073766]/10 transition-[border-color,box-shadow] duration-150"
            />
          </div>

          {/* แท็บประเภทตู้ (Container Filter Buttons: Segmented Control) */}
          <div className="p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 inline-flex items-center gap-1 flex-wrap">
            {[
              ["all", "ทั้งหมด", bucketCounts.all],
              ["40' HQ/HC", "40' HC/HQ", bucketCounts["40' HQ/HC"]],
              ["40' DC", "40' DC", bucketCounts["40' DC"]],
              ["20' DC", "20' DC", bucketCounts["20' DC"]],
              ["รถบรรทุก 4/6 ล้อ", "รถบรรทุก 4/6 ล้อ", bucketCounts["รถบรรทุก 4/6 ล้อ"]],
            ].map(([k, label, count]) => {
              const active = transBucket === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setTransBucket(k as string);
                    setTransPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? "bg-[#071a2f] text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`font-mono text-[11px] px-1.5 py-0.2 rounded-full ${
                      active ? "bg-white/20 text-white" : "bg-slate-200/80 text-slate-600"
                    }`}
                  >
                    {fmtNum(count as number)}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ดรอปดาวน์เลือกเดือนแบบ Checklist (เลือกได้หลายเดือน) */}
          <div className="relative" ref={monthDropdownRef}>
            <button
              type="button"
              onClick={() => setMonthDropdownOpen((v) => !v)}
              aria-expanded={monthDropdownOpen}
              aria-haspopup="listbox"
              aria-label="กรองเที่ยวรถตามเดือน (เลือกได้หลายเดือน)"
              className={`h-9 px-3 rounded-lg border text-xs font-semibold outline-none inline-flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                selectedMonths.length > 0
                  ? "border-[#0284c7] bg-[#f0f9ff] text-[#0369a1] ring-1 ring-[#0284c7]"
                  : "border-slate-200 bg-white text-[#073766] hover:border-slate-300"
              }`}
            >
              <span className="truncate max-w-[180px]">
                {selectedMonths.length === 0
                  ? "ทุกเดือน (All 12 Months)"
                  : selectedMonths.length <= 2
                  ? selectedMonths
                      .map((k) => MONTH_FILTER_OPTIONS.find((m) => m.key === k)?.label || k)
                      .join(", ")
                  : `เลือกแล้ว ${selectedMonths.length} เดือน`}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  monthDropdownOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {monthDropdownOpen && (
              <div className="absolute left-0 top-full mt-1.5 z-50 w-[300px] max-w-[90vw] rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 font-medium">
                    เลือกได้หลายเดือน ({selectedMonths.length}/{monthOptions.length})
                  </span>
                  {selectedMonths.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMonths([]);
                        setTransPage(1);
                      }}
                      className="text-[#0284c7] hover:underline font-semibold cursor-pointer"
                    >
                      ทุกเดือน
                    </button>
                  )}
                </div>

                <div
                  className="grid grid-cols-2 gap-1 p-2"
                  role="listbox"
                  aria-multiselectable="true"
                >
                  {monthOptions.map((m) => {
                    const checked = selectedMonths.includes(m.key);
                    return (
                      <button
                        key={m.key}
                        type="button"
                        role="option"
                        aria-selected={checked}
                        onClick={() => toggleMonth(m.key)}
                        className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-md text-xs text-left cursor-pointer select-none border transition-colors ${
                          checked
                            ? "bg-[#f0f9ff] border-[#bae6fd] text-[#0369a1] font-semibold"
                            : "border-transparent text-slate-700 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? "bg-[#0284c7] border-[#0284c7] text-white"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                          </span>
                          <span className="truncate">{m.label}</span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                          {m.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* ปุ่มล้างตัวกรอง (1 คลิก) */}
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>ล้างตัวกรอง</span>
            </button>
          )}
        </div>

        {/* Dropdown เลือกเรียงลำดับ & สรุปจำนวนรายการที่พบ */}
        <div className="flex flex-wrap items-center gap-2.5 ml-auto">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-medium">เรียงตาม:</span>
            <select
              aria-label="เรียงลำดับรายการเที่ยวรถ"
              value={`${sortCol}_${sortDir}`}
              onChange={(e) => {
                const [col, dir] = e.target.value.split("_") as [
                  "tsNo" | "deliverDate" | "customer",
                  "asc" | "desc"
                ];
                setSortCol(col);
                setSortDir(dir);
                setTransPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] outline-none focus:border-[#f56a22] focus:ring-1 focus:ring-[#f56a22] cursor-pointer"
            >
              <option value="tsNo_desc">ใหม่สุดก่อน (Job No)</option>
              <option value="tsNo_asc">เก่าสุดก่อน (Job No)</option>
              <option value="customer_asc">ชื่อลูกค้า (A-Z / ก-ฮ)</option>
              <option value="deliverDate_desc">วันที่ส่งมอบล่าสุดก่อน</option>
              <option value="deliverDate_asc">วันที่ส่งมอบเก่าสุดก่อน</option>
            </select>
          </div>

          <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
            พบ <strong className="text-slate-900 num font-bold">{fmtNum(filteredTransport.length)}</strong> เที่ยวรถ
          </span>
        </div>
      </div>

      {/* --------------------------------------------------------------------
       * STATUS FILTER BAR: ตัวกรองด่วนตามสถานะเที่ยวรถ พร้อมจำนวน
       * -------------------------------------------------------------------- */}
      <div className="px-4 py-2.5 bg-[#f8fafc] border-b border-[#dce2e8] flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-[#073766] flex items-center gap-1.5 mr-1 select-none">
          <Layers className="w-3.5 h-3.5 text-[#073766]" />
          <span>สถานะ:</span>
        </span>
        <button
          type="button"
          onClick={() => {
            setStatusFilter([]);
            setTransPage(1);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-[background-color,border-color,color,box-shadow] duration-150 ease-out text-xs font-medium cursor-pointer ${
            statusFilter.length === 0
              ? "bg-[#071a2f] border-[#071a2f] text-white shadow-sm font-semibold"
              : "bg-white border-[#dce2e8] text-[#526275] hover:bg-slate-100 hover:text-[#102238]"
          }`}
        >
          <span>ทั้งหมด</span>
          <span
            className={`px-1.5 text-[11px] rounded-md font-mono font-semibold ${
              statusFilter.length === 0 ? "bg-white/20 text-white" : "bg-slate-100 text-[#526275]"
            }`}
          >
            {fmtNum(beforeStatus.length)}
          </span>
        </button>
        {statusOptions.map((s) => {
          const isActive = statusFilter.length === 1 && statusFilter[0] === s.key;
          const style = STATUS_STYLE[s.key];
          return (
            <button
              key={s.key}
              type="button"
              title={`${s.label} (คลิกเพื่อกรอง / คลิกซ้ำเพื่อยกเลิก)`}
              onClick={() => {
                setStatusFilter(isActive ? [] : [s.key]);
                setTransPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-[background-color,border-color,color,box-shadow] duration-150 ease-out text-xs font-medium cursor-pointer ${
                isActive ? `${style.badge} shadow-sm font-semibold ring-1 ring-current` : `${style.badge} hover:shadow-sm`
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
              <span>{s.key}</span>
              <span className="px-1.5 text-[11px] rounded-md font-mono font-semibold bg-white/70">{fmtNum(s.count)}</span>
            </button>
          );
        })}
      </div>

      {/* --------------------------------------------------------------------
       * TABLE: รายการเที่ยวรถในตารางเดินรถ
       * -------------------------------------------------------------------- */}
      <div className="table-scroll">
        <table className="w-full text-left border-collapse min-w-[1420px]">
          <thead>
            <tr className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] font-bold text-slate-700 whitespace-nowrap">
              <th className="py-3.5 pl-4 pr-1 w-10 text-right text-slate-400">#</th>
              <th className="py-3.5 px-4">
                <ColumnFilter
                  label="Job No."
                  active={Boolean(tsFilter.trim())}
                  onClear={() => {
                    setTsFilter("");
                    setTransPage(1);
                  }}
                >
                  <FilterText
                    value={tsFilter}
                    onChange={(v) => {
                      setTsFilter(v);
                      setTransPage(1);
                    }}
                    placeholder="เลข Job เช่น TS2611"
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3">Join No.</th>
              <th className="py-3.5 px-3">Customer</th>
              <th className="py-3.5 px-3">From</th>
              <th className="py-3.5 px-3">To</th>
              <th className="py-3.5 px-3">Delivery By</th>
              <th className="py-3.5 px-3">รถ</th>
              <th className="py-3.5 px-3">
                <ColumnFilter
                  label="Delivery Actually Date"
                  active={Boolean(deliver.from || deliver.to)}
                  onClear={() => {
                    setDeliver({ from: "", to: "" });
                    setTransPage(1);
                  }}
                >
                  <FilterDateRange
                    from={deliver.from}
                    to={deliver.to}
                    onChange={(from, to) => {
                      setDeliver({ from, to });
                      setTransPage(1);
                    }}
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3">Inv No.</th>
              <th className="py-3.5 px-3">
                <ColumnFilter
                  label="Status"
                  active={statusFilter.length > 0}
                  onClear={() => {
                    setStatusFilter([]);
                    setTransPage(1);
                  }}
                >
                  <FilterOptions
                    options={statusOptions}
                    selected={statusFilter}
                    onToggle={(k) => {
                      setStatusFilter((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
                      setTransPage(1);
                    }}
                  />
                </ColumnFilter>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[13px] tabular-nums">
            {filteredTransport.length === 0 && (
              <tr>
                <td colSpan={11} className="py-12 px-4 text-center text-slate-500">
                  ไม่พบเที่ยวรถที่ตรงกับตัวกรอง
                </td>
              </tr>
            )}
            {pagedTransport.map((r, idx) => {
              const st = transportStatus(r);
              const style = STATUS_STYLE[st];
              const joinNo = r.joinNo || r.jobNo || "";
              const planDate = transportDeliveryDate(r);
              const deliveryBy = r.deliveryBy || r.transporter || "";
              return (
                <tr
                  key={`${r.transportNo || r.tripNo}-${idx}`}
                  className="hover:bg-slate-50/70 transition-colors"
                >
                  <td className="py-3 pl-4 pr-1 w-10 text-right text-[12px] text-slate-400 tabular-nums select-none">{(transPageSize === -1 ? 0 : (transPage - 1) * transPageSize) + idx + 1}</td>
                  {/* Job No. (TS) */}
                  <td className="py-3 px-4 font-mono font-bold text-[#073766] whitespace-nowrap">
                    {r.transportNo || r.tripNo || "—"}
                  </td>

                  {/* Join No. — เปิด Job หลักได้ถ้าผูกกับงานในระบบ */}
                  <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                    {r.jobNo ? (
                      <button
                        type="button"
                        onClick={() => onSelectJobNo(r.jobNo!)}
                        aria-label={`เปิดดูรายละเอียดงาน ${r.jobNo}`}
                        className="px-2.5 py-0.5 rounded-md border border-[#fed7aa] bg-[#fff7ed] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-white text-[#c2410c] font-mono text-xs font-semibold transition-[background-color,border-color,color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] cursor-pointer"
                      >
                        {joinNo}
                      </button>
                    ) : joinNo ? (
                      <span className="text-slate-600">{joinNo}</span>
                    ) : (
                      dash
                    )}
                  </td>

                  {/* Customer */}
                  <td className="py-3 px-3 max-w-[240px]">
                    <div className="text-slate-900 font-semibold truncate" title={r.customer || ""}>
                      {r.customer || "—"}
                    </div>
                  </td>

                  {/* From */}
                  <td className="py-3 px-3 max-w-[180px] text-xs text-slate-700">
                    <div className="truncate" title={r.pickupLocation || ""}>
                      {r.pickupLocation || dash}
                    </div>
                  </td>

                  {/* To */}
                  <td className="py-3 px-3 max-w-[200px] text-xs text-[#073766] font-medium">
                    <div className="truncate" title={r.deliveryLocation || ""}>
                      {r.deliveryLocation || dash}
                    </div>
                  </td>

                  {/* Delivery By */}
                  <td className="py-3 px-3 max-w-[160px] text-xs">
                    {deliveryBy ? (
                      <span
                        className="inline-block max-w-full truncate px-1.5 py-0.5 rounded bg-slate-50 text-slate-700 border border-slate-200 font-semibold"
                        title={deliveryBy}
                      >
                        {deliveryBy}
                      </span>
                    ) : (
                      dash
                    )}
                  </td>

                  {/* รถ: ขนาด/ประเภทรถ + ทะเบียน */}
                  <td className="py-3 px-3 max-w-[170px] text-xs">
                    {r.truckType || r.plateNo ? (
                      <>
                        <div className="truncate font-semibold text-slate-800" title={r.truckType || ""}>
                          {r.truckType || dash}
                        </div>
                        {r.plateNo && (
                          <div className="truncate text-[11px] text-slate-500" title={r.plateNo}>
                            ทะเบียน {r.plateNo}
                          </div>
                        )}
                      </>
                    ) : (
                      dash
                    )}
                  </td>

                  {/* Delivery Actually Date */}
                  <td className="py-3 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                    {r.deliveryActualDate || dash}
                  </td>

                  {/* Inv No. */}
                  <td className="py-3 px-3 font-mono text-xs whitespace-nowrap max-w-[180px]">
                    {r.invoiceNo ? (
                      <span className="block truncate text-emerald-800 font-semibold" title={r.invoiceNo}>
                        {r.invoiceNo}
                      </span>
                    ) : (
                      dash
                    )}
                  </td>

                  {/* Status: Booking / Control / Complete */}
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11.5px] font-semibold px-2.5 py-0.5 rounded-full border ${style.badge}`}
                      title={
                        st === "Complete"
                          ? `ออกใบแจ้งหนี้แล้ว: ${r.invoiceNo}`
                          : st === "Cancelled"
                          ? "ยกเลิก"
                          : planDate
                          ? `วันส่ง (Delivery Request Date): ${planDate}`
                          : "ยังไม่มีวันส่ง"
                      }
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                      <span>{st}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* --------------------------------------------------------------------
       * PAGINATION TOOLBAR: ตัวเลือกสลับหน้า และจำนวนแถวต่อหน้า
       * -------------------------------------------------------------------- */}
      <div className="px-4 py-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 bg-slate-50/50">
        <div className="flex items-center gap-2">
          <span>แสดงแถวต่อหน้า:</span>
          <select
            aria-label="เลือกจำนวนรายการต่อหน้า"
            value={transPageSize}
            onChange={(e) => {
              setTransPageSize(Number(e.target.value));
              setTransPage(1);
            }}
            className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 outline-none focus:border-[#073766] focus:ring-1 focus:ring-[#073766] transition-[border-color,box-shadow]"
          >
            <option value={25}>25 รายการ</option>
            <option value={50}>50 รายการ</option>
            <option value={100}>100 รายการ</option>
            <option value={-1}>ทั้งหมด ({filteredTransport.length})</option>
          </select>
          <span className="ml-2 font-mono">
            หน้า <b className="text-slate-900">{transPage}</b> จาก {transTotalPages}
          </span>
        </div>

        {transPageSize !== -1 && (
          <div className="flex gap-1.5">
            <button
              type="button"
              aria-label="หน้าก่อนหน้า"
              disabled={transPage <= 1}
              onClick={() => setTransPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-700 transition-[background-color,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766] cursor-pointer"
            >
              ก่อนหน้า
            </button>
            <button
              type="button"
              aria-label="หน้าถัดไป"
              disabled={transPage >= transTotalPages}
              onClick={() => setTransPage((p) => p + 1)}
              className="px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-medium text-slate-700 transition-[background-color,border-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766] cursor-pointer"
            >
              ถัดไป
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
