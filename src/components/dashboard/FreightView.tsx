"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — AIR / OCEAN FREIGHT
 * ============================================================================
 * แสดงงาน Freight จากรายงาน FWD (Booking Report AIR/SEA + Job Submitted Summary)
 *   SI = Ocean Import · SE = Ocean Export · AI = Air Import · AE = Air Export
 * - แท็บแยกประเภทงาน พร้อมจำนวน
 * - KPI: จำนวนงาน, งานค้าง (Job Control)
 * - ค้นหา กรองเดือน กรองสถานะ เรียงลำดับ แบ่งหน้า คลิกแถวเพื่อดูรายละเอียด
 * - อัปโหลดไฟล์ .xls รายงานใหม่เพื่ออัปเดตข้อมูล (แยกชนิด AIR/SEA อัตโนมัติ)
 * ============================================================================
 */

import React, { useMemo, useRef, useState } from "react";
import { Search, UploadCloud, ChevronDown, ChevronRight, AlertTriangle, X } from "lucide-react";
import {
  FreightDataset,
  FreightMode,
  FreightRecord,
  FREIGHT_MODE_META,
  freightWarnings,
  mergeFreight,
  parseBookingRows,
  teuOf,
} from "@/lib/freight-parser";
import { fmtNum, fmtDate, fmtMonth } from "@/lib/dashboard-helpers";
import ColumnFilter, {
  countOptions,
  DateRange,
  FilterDateRange,
  FilterOptions,
  FilterText,
  inRange,
  NO_RANGE,
} from "./ColumnFilter";

type ModeTab = "all" | FreightMode;
type StatusFilter = "all" | "complete" | "control" | "none" | "warn";
type SortCol = "sched" | "jobNo" | "jobDate" | "etd" | "eta" | "customer";
/** วันที่หลักของงาน: นำเข้า (SI/AI) ดู ETA วันถึง · ส่งออก (SE/AE) ดู ETD วันออก */
const isImport = (r: FreightRecord) => r.mode === "SI" || r.mode === "AI";
const schedKey = (r: FreightRecord) => (isImport(r) ? r.eta && `${r.eta} ${r.etaTime}` : r.etd && `${r.etd} ${r.etdTime}`);

const STATUS_OPTIONS: { key: Exclude<StatusFilter, "all">; label: string }[] = [
  { key: "complete", label: "Job Complete" },
  { key: "control", label: "Job Control" },
  { key: "none", label: "ไม่ระบุ" },
  { key: "warn", label: "ข้อมูลผิดปกติ" },
];

const MODE_TABS: { id: ModeTab; label: string }[] = [
  { id: "all", label: "ทั้งหมด" },
  { id: "SI", label: "SI · Ocean Import" },
  { id: "SE", label: "SE · Ocean Export" },
  { id: "AI", label: "AI · Air Import" },
  { id: "AE", label: "AE · Air Export" },
];

const MODE_BADGE: Record<FreightMode, string> = {
  SI: "bg-sky-50 text-sky-800 border-sky-200",
  SE: "bg-indigo-50 text-indigo-800 border-indigo-200",
  AI: "bg-amber-50 text-amber-800 border-amber-200",
  AE: "bg-orange-50 text-orange-800 border-orange-200",
};

const PAGE_SIZE = 50;

function statusKey(s: string): "complete" | "control" | "none" {
  const v = s.toLowerCase();
  if (v.includes("complete")) return "complete";
  if (v.includes("control")) return "control";
  return "none";
}

function StatusBadge({ status }: { status: string }) {
  const k = statusKey(status);
  const cls =
    k === "complete"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : k === "control"
      ? "bg-amber-50 text-amber-800 border-amber-200"
      : "bg-slate-50 text-slate-500 border-slate-200";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${cls}`}>
      {status || "ไม่ระบุ"}
    </span>
  );
}

function containerText(r: FreightRecord): string {
  const parts: string[] = [];
  if (r.c20) parts.push(`${r.c20}×20'`);
  if (r.c20rf) parts.push(`${r.c20rf}×20'RF`);
  if (r.c40) parts.push(`${r.c40}×40'`);
  if (r.c40hq) parts.push(`${r.c40hq}×40'HQ`);
  if (r.c40rf) parts.push(`${r.c40rf}×40'RF`);
  if (r.lclCbm) parts.push(`LCL ${fmtNum(Math.round(r.lclCbm * 1000) / 1000)} CBM`);
  return parts.join(" + ") || "—";
}

function volumeText(r: FreightRecord): string {
  if (FREIGHT_MODE_META[r.mode].transport === "air") {
    return r.chargeKg ? `${fmtNum(r.chargeKg)} kg` : "—";
  }
  return containerText(r);
}

const shortPort = (p: string) => p.split(",")[0].trim() || "—";

interface FreightViewProps {
  dataset: FreightDataset;
  onDatasetChange: (next: FreightDataset) => void;
  showToast: (msg: string) => void;
  /** คำค้นเริ่มต้น เช่น เลขงานที่เปิดมาจากหน้ารายบริษัท */
  initialQuery?: string;
}

export default function FreightView({ dataset, onDatasetChange, showToast, initialQuery = "" }: FreightViewProps) {
  const records = dataset.records;
  const [mode, setMode] = useState<ModeTab>("all");
  const [q, setQ] = useState(initialQuery);
  const [month, setMonth] = useState("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  // ตัวกรองจากหัวคอลัมน์ (สถานะใช้ร่วมกับช่องด้านบน)
  const [jobNoFilter, setJobNoFilter] = useState("");
  const [customers, setCustomers] = useState<string[]>([]);
  const [jobDate, setJobDate] = useState<DateRange>(NO_RANGE);
  const [etd, setEtd] = useState<DateRange>(NO_RANGE);
  const [eta, setEta] = useState<DateRange>(NO_RANGE);
  // การเรียงลำดับ เลือกจากช่อง "เรียงตาม" ค่าเริ่มต้น: ตามวันที่ของงาน (นำเข้า = ETA, ส่งออก = ETD) ล่าสุดก่อน
  const [sortCol, setSortCol] = useState<SortCol>("sched");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const months = useMemo(
    () => {
      // ใส่เดือนปัจจุบัน (เวลาไทย) เสมอ แม้ยังไม่มีงานเปิดในเดือนนั้น
      const current = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
      const set = new Set(records.map((r) => r.jobDate.slice(0, 7)).filter(Boolean));
      set.add(current);
      return Array.from(set).sort().reverse();
    },
    [records]
  );

  // ตัวเลือกในเมนูหัวคอลัมน์ ตามแท็บและเดือนที่เลือก
  const { customerOptions, statusOptions } = useMemo(() => {
    const scope = records.filter(
      (r) => (mode === "all" || r.mode === mode) && (month === "all" || r.jobDate.startsWith(month))
    );
    const matches = (r: FreightRecord, k: StatusFilter) =>
      k === "warn" ? freightWarnings(r).length > 0 : statusKey(r.status) === k;
    return {
      customerOptions: countOptions(scope.map((r) => r.customer)),
      statusOptions: STATUS_OPTIONS.map((s) => ({ ...s, count: scope.filter((r) => matches(r, s.key)).length })),
    };
  }, [records, mode, month]);

  const hasFilters =
    Boolean(q.trim() || jobNoFilter.trim()) ||
    month !== "all" ||
    status !== "all" ||
    customers.length > 0 ||
    [jobDate, etd, eta].some((r) => r.from || r.to);

  const clearFilters = () => {
    setQ("");
    setJobNoFilter("");
    setMonth("all");
    setStatus("all");
    setCustomers([]);
    setJobDate(NO_RANGE);
    setEtd(NO_RANGE);
    setEta(NO_RANGE);
    setPage(1);
  };

  // ทุกตัวกรอง (ยังไม่กรองโหมด เพื่อใช้นับจำนวนบนแท็บ)
  const baseFiltered = useMemo(() => {
    const low = q.trim().toLowerCase();
    const jobKey = jobNoFilter.replace(/\s+/g, "").toUpperCase();
    return records.filter((r) => {
      if (month !== "all" && !r.jobDate.startsWith(month)) return false;
      if (jobKey && !r.jobNo.toUpperCase().includes(jobKey)) return false;
      if (customers.length > 0 && !customers.includes(r.customer)) return false;
      if (!inRange(r.jobDate, jobDate) || !inRange(r.etd, etd) || !inRange(r.eta, eta)) return false;
      if (status === "warn") {
        if (freightWarnings(r).length === 0) return false;
      } else if (status !== "all" && statusKey(r.status) !== status) return false;
      if (low) {
        const hay = [
          r.jobNo, r.customer, r.shipper, r.consignee, r.agent, r.houseNo, r.masterNo,
          r.voyage, r.bookingNo, r.origin, r.destination, r.commodity, r.carrier, r.coload,
          r.feeder, r.linerBooking, r.invoiceNo, r.poNo, r.dischargePort,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(low)) return false;
      }
      return true;
    });
  }, [records, q, month, status, jobNoFilter, customers, jobDate, etd, eta]);

  const modeCounts = useMemo(() => {
    const c: Record<ModeTab, number> = { all: baseFiltered.length, SI: 0, SE: 0, AI: 0, AE: 0 };
    for (const r of baseFiltered) c[r.mode]++;
    return c;
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    const list = mode === "all" ? [...baseFiltered] : baseFiltered.filter((r) => r.mode === mode);
    const d = sortDir === "asc" ? 1 : -1;
    // ลำดับงานจากเลขงาน: yymm + เลขรัน (ไม่สนคำนำหน้า SI/SE/AI/AE) เช่น SI26120004 → "26120004"
    const seq = (r: FreightRecord) => r.jobNo.slice(2);
    list.sort((a, b) => {
      let va = "", vb = "";
      if (sortCol === "sched") { va = schedKey(a); vb = schedKey(b); }
      else if (sortCol === "jobNo") { va = seq(a); vb = seq(b); }
      else if (sortCol === "etd") { va = a.etd && `${a.etd} ${a.etdTime}`; vb = b.etd && `${b.etd} ${b.etdTime}`; }
      else if (sortCol === "eta") { va = a.eta && `${a.eta} ${a.etaTime}`; vb = b.eta && `${b.eta} ${b.etaTime}`; }
      else if (sortCol === "customer") { va = a.customer; vb = b.customer; }
      else { va = a.jobDate; vb = b.jobDate; }
      if (va !== vb) {
        if (!va) return 1;
        if (!vb) return -1;
        return va.localeCompare(vb) * d;
      }
      // ค่าเท่ากัน: เลขงานใหม่ก่อน → วันเปิดงานใหม่ก่อน → เลขงานเต็ม
      return seq(b).localeCompare(seq(a)) || b.jobDate.localeCompare(a.jobDate) || b.jobNo.localeCompare(a.jobNo);
    });
    return list;
  }, [baseFiltered, mode, sortCol, sortDir]);

  const kpi = useMemo(() => {
    let control = 0, air = 0, ocean = 0;
    for (const r of filtered) {
      if (statusKey(r.status) === "control") control++;
      if (FREIGHT_MODE_META[r.mode].transport === "air") air++;
      else ocean++;
    }
    return { total: filtered.length, control, air, ocean };
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const curPage = Math.min(page, totalPages);
  const paged = filtered.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);

  /** ตัวกรองช่วงวันที่บนหัวคอลัมน์ */
  const dateFilter = (label: string, value: DateRange, set: (r: DateRange) => void) => (
    <ColumnFilter
      label={label}
      active={Boolean(value.from || value.to)}
      onClear={() => {
        set(NO_RANGE);
        setPage(1);
      }}
    >
      <FilterDateRange
        from={value.from}
        to={value.to}
        onChange={(from, to) => {
          set({ from, to });
          setPage(1);
        }}
      />
    </ColumnFilter>
  );

  /* ------------------------------------------------------------------------
   * อัปโหลดรายงาน .xls (AIR = Daily Shipment Report, SEA = Booking Report)
   * ------------------------------------------------------------------------ */
  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const XLSX = await import("xlsx");
      let next = records;
      const notes: string[] = [];
      const names: string[] = [];
      for (const file of Array.from(files)) {
        const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: true });
        const { kind, records: recs } = parseBookingRows(rows);
        if (!kind || recs.length === 0) {
          notes.push(`${file.name}: ไม่ใช่รายงาน AIR/SEA`);
          continue;
        }
        next = mergeFreight(next, recs);
        names.push(file.name);
        notes.push(`${file.name}: ${kind === "air" ? "AIR" : "SEA"} ${recs.length} งาน`);
      }
      if (names.length === 0) {
        showToast(notes.join(" · "));
        return;
      }
      const sources = Array.from(new Set([...dataset.sources, ...names]));
      const res = await fetch("/api/freight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ records: next, sources }),
      });
      const json = await res.json().catch(() => ({}));
      onDatasetChange({ records: next, sources, generatedAt: json.generatedAt || new Date().toISOString() });
      setPage(1);
      showToast(
        res.ok && json.ok
          ? `อัปเดตแล้ว — ${notes.join(" · ")}`
          : `แสดงผลแล้วแต่ยังไม่ได้บันทึก: ${json.error || res.statusText} — ${notes.join(" · ")}`
      );
    } catch (err) {
      showToast(`อ่านไฟล์ไม่สำเร็จ: ${(err as Error).message}`);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const isAirTab = mode === "AI" || mode === "AE";
  const isOceanTab = mode === "SI" || mode === "SE";

  return (
    <div className="space-y-4">
      {/* KPI CARDS */}
      <div className="grid grid-cols-2 gap-3">
        <Kpi label="จำนวนงาน" value={fmtNum(kpi.total)} sub={`Air ${fmtNum(kpi.air)} · Ocean ${fmtNum(kpi.ocean)}`} />
        <Kpi label="งานค้าง (Job Control)" value={fmtNum(kpi.control)} sub="ยังไม่ปิดงาน" accent={kpi.control > 0} />
      </div>

      <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden">
        {/* TOOLBAR */}
        <div className="p-4 border-b border-slate-200/80 flex flex-col gap-3 bg-[#fafbfc]">
          <div className="p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 inline-flex items-center gap-1 flex-wrap self-start">
            {MODE_TABS.map((t) => {
              const active = mode === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMode(t.id);
                    setPage(1);
                    setExpanded(null);
                  }}
                  className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold transition-[background-color,color] duration-150 cursor-pointer flex items-center gap-1.5 ${
                    active ? "bg-[#071a2f] text-white shadow-xs" : "text-slate-600 hover:text-slate-900 hover:bg-white"
                  }`}
                >
                  {t.label}
                  <span
                    className={`px-1.5 rounded text-[10.5px] tabular-nums ${
                      active ? "bg-white/15 text-white" : "bg-white text-slate-500 border border-slate-200"
                    }`}
                  >
                    {fmtNum(modeCounts[t.id])}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-[300px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="ค้นหางาน Freight"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
                placeholder="ค้นหา Job, ลูกค้า, HAWB/HBL, เที่ยวบิน/เรือ, ท่า..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-[#073766] focus:ring-2 focus:ring-[#073766]/10"
              />
            </div>
            <select
              aria-label="กรองเดือนเปิดงาน"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 cursor-pointer"
            >
              <option value="all">ทุกเดือน</option>
              {months.map((m) => (
                <option key={m} value={m}>
                  {fmtMonth(m)}
                </option>
              ))}
            </select>
            <select
              aria-label="กรองสถานะ"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as StatusFilter);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 cursor-pointer"
            >
              <option value="all">ทุกสถานะ</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> ล้างตัวกรอง
              </button>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                เรียงตาม:
                <select
                  value={`${sortCol}_${sortDir}`}
                  onChange={(e) => {
                    const [col, dir] = e.target.value.split("_") as [SortCol, "asc" | "desc"];
                    setSortCol(col);
                    setSortDir(dir);
                    setPage(1);
                  }}
                  className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer"
                >
                  <option value="sched_desc">ตามงาน · ล่าสุดก่อน (Import=ETA, Export=ETD)</option>
                  <option value="sched_asc">ตามงาน · เก่าสุดก่อน (Import=ETA, Export=ETD)</option>
                  <option value="jobNo_desc">ใหม่สุดก่อน (Job No)</option>
                  <option value="jobNo_asc">เก่าสุดก่อน (Job No)</option>
                  <option value="jobDate_desc">วันเปิดงานล่าสุดก่อน</option>
                  <option value="jobDate_asc">วันเปิดงานเก่าสุดก่อน</option>
                  <option value="etd_desc">ETD วันเรือออก · ล่าสุดก่อน</option>
                  <option value="etd_asc">ETD วันเรือออก · เก่าสุดก่อน</option>
                  <option value="eta_desc">ETA วันเรือถึง · ล่าสุดก่อน</option>
                  <option value="eta_asc">ETA วันเรือถึง · เก่าสุดก่อน</option>
                  <option value="customer_asc">ชื่อลูกค้า (A-Z / ก-ฮ)</option>
                </select>
              </label>
              <input
                ref={fileRef}
                type="file"
                accept=".xls,.xlsx"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                title="อัปโหลด Daily Shipment Report (AIR) หรือ Booking Report (SEA) ไฟล์ .xls"
                className="h-9 px-3 rounded-lg bg-[#071a2f] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#0c2340] disabled:opacity-60 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {uploading ? "กำลังอ่านไฟล์..." : "อัปโหลดรายงาน .xls"}
              </button>
            </div>
          </div>
        </div>

        {/* TABLE */}
        <div className="table-scroll [--th-bg:#f3f5f8]">
          <table className="w-full text-left border-collapse min-w-[1180px]">
            <thead className="bg-[#f3f5f8] text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="pl-4 pr-2 py-2.5 w-6" />
                <th className="px-2 py-2.5 w-10 text-right font-semibold">#</th>
                <Th>
                  <ColumnFilter
                    label="Job No"
                    active={Boolean(jobNoFilter.trim())}
                    onClear={() => {
                      setJobNoFilter("");
                      setPage(1);
                    }}
                  >
                    <FilterText
                      value={jobNoFilter}
                      onChange={(v) => {
                        setJobNoFilter(v);
                        setPage(1);
                      }}
                      placeholder="เลขงาน เช่น SI2611"
                    />
                  </ColumnFilter>
                </Th>
                <Th>{dateFilter("วันเปิดงาน", jobDate, setJobDate)}</Th>
                <Th>
                  <ColumnFilter
                    label="ลูกค้า"
                    active={customers.length > 0}
                    onClear={() => {
                      setCustomers([]);
                      setPage(1);
                    }}
                  >
                    <FilterOptions
                      searchable
                      options={customerOptions}
                      selected={customers}
                      onToggle={(k) => {
                        setCustomers((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
                        setPage(1);
                      }}
                    />
                  </ColumnFilter>
                </Th>
                <Th>{isAirTab ? "HAWB / MAWB" : isOceanTab ? "HBL / M-B/L" : "House / Master"}</Th>
                <Th>{isAirTab ? "เที่ยวบิน" : isOceanTab ? "เรือ / เที่ยว" : "เที่ยวบิน / เรือ"}</Th>
                <Th>เส้นทาง</Th>
                <Th><span title="ETD = วันเรือออก / เครื่องบินออก">{dateFilter("ETD", etd, setEtd)}</span></Th>
                <Th><span title="ETA = วันเรือถึง / เครื่องบินถึง">{dateFilter("ETA", eta, setEta)}</span></Th>
                <Th className="text-right">{isAirTab ? "หีบห่อ / GW / CW" : isOceanTab ? "ตู้ / LCL" : "ปริมาณ"}</Th>
                <Th>
                  <ColumnFilter
                    label="สถานะ"
                    active={status !== "all"}
                    onClear={() => {
                      setStatus("all");
                      setPage(1);
                    }}
                  >
                    <FilterOptions
                      single
                      options={statusOptions}
                      selected={[status]}
                      onToggle={(k) => {
                        setStatus(status === k ? "all" : (k as StatusFilter));
                        setPage(1);
                      }}
                    />
                  </ColumnFilter>
                </Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e5e9ee] text-[12.5px] tabular-nums">
              {paged.length === 0 && (
                <tr>
                  <td colSpan={12} className="px-4 py-12 text-center text-slate-500 text-sm">
                    ไม่พบงานที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              )}
              {paged.map((r, i) => {
                const open = expanded === r.jobNo;
                const air = FREIGHT_MODE_META[r.mode].transport === "air";
                const warns = freightWarnings(r);
                return (
                  <React.Fragment key={r.jobNo}>
                    <tr
                      tabIndex={0}
                      role="button"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? null : r.jobNo)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setExpanded(open ? null : r.jobNo);
                        }
                      }}
                      className={`cursor-pointer hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#073766] ${open ? "bg-slate-50" : ""}`}
                    >
                      <td className="pl-4 pr-2 py-2.5 text-slate-400">
                        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      </td>
                      <td className="px-2 py-2.5 w-10 text-right text-[12px] text-slate-400 select-none">{(curPage - 1) * PAGE_SIZE + i + 1}</td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        <span className={`inline-block mr-1.5 px-1.5 py-0.5 rounded border text-[10.5px] font-bold ${MODE_BADGE[r.mode]}`}>
                          {r.mode}
                        </span>
                        <span className="font-semibold text-slate-900">{r.jobNo}</span>
                        {warns.length > 0 && (
                          <span title={warns.join("\n")} aria-label={`ข้อมูลผิดปกติ ${warns.length} จุด`}>
                            <AlertTriangle className="w-3.5 h-3.5 inline ml-1.5 -mt-0.5 text-amber-500" />
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap text-slate-700">{fmtDate(r.jobDate)}</td>
                      <td className="px-2 py-2.5 max-w-[240px] truncate text-slate-900" title={r.customer}>
                        {r.customer || "—"}
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap">
                        <div className="text-slate-800">{r.houseNo || "—"}</div>
                        <div className="text-[11px] text-slate-500">{r.masterNo || "—"}</div>
                      </td>
                      <td className="px-2 py-2.5 max-w-[170px] truncate text-slate-700" title={r.voyage}>
                        {r.voyage || "—"}
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap text-slate-700">
                        {air ? (
                          <>{r.origin || "—"} → {r.destination || "—"}</>
                        ) : (
                          <span title={`${r.origin} → ${r.destination}`}>
                            {shortPort(r.origin)} → {shortPort(r.destination)}
                          </span>
                        )}
                      </td>
                      <td className={`px-2 py-2.5 whitespace-nowrap ${!isImport(r) ? "font-bold text-[#102238]" : "text-slate-500"}`} title={!isImport(r) ? "งานส่งออก ใช้ ETD (วันออก) เป็นวันหลัก" : undefined}>
                        {fmtDate(r.etd)}
                        {r.etdTime && <span className="text-[11px] text-slate-500 ml-1">{r.etdTime}</span>}
                      </td>
                      <td className={`px-2 py-2.5 whitespace-nowrap ${isImport(r) ? "font-bold text-[#102238]" : "text-slate-500"}`} title={isImport(r) ? "งานนำเข้า ใช้ ETA (วันถึง) เป็นวันหลัก" : undefined}>
                        {fmtDate(r.eta)}
                        {r.etaTime && <span className="text-[11px] text-slate-500 ml-1">{r.etaTime}</span>}
                      </td>
                      <td className="px-2 py-2.5 whitespace-nowrap text-right text-slate-800">
                        {air ? (
                          <>
                            <span className="text-slate-500">{fmtNum(r.packages)} pkg · {fmtNum(r.grossKg)} / </span>
                            <span className="font-semibold">{fmtNum(r.chargeKg)} kg</span>
                            {r.chargeByVolume && (
                              <span className="ml-1 text-[10px] font-bold text-indigo-700" title="คิดเงินตามน้ำหนักปริมาตร">
                                V
                              </span>
                            )}
                          </>
                        ) : (
                          volumeText(r)
                        )}
                      </td>
                      <td className="px-2 pr-4 py-2.5">
                        <StatusBadge status={r.status} />
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-slate-50/70">
                        <td />
                        <td colSpan={11} className="px-2 pb-4 pt-1">
                          <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-2 text-[12px]">
                            <Detail k="ประเภท" v={`${r.mode} · ${FREIGHT_MODE_META[r.mode].label}`} />
                            <Detail
                              k="วันเปิดงาน (สรุปงาน ACC)"
                              v={r.openDate ? `${fmtDate(r.openDate)} · ${fmtNum(r.daysOpen)} วัน` : ""}
                            />
                            <Detail k="Shipper" v={r.shipper} />
                            <Detail k="Consignee" v={r.consignee} />
                            <Detail k="Agent" v={r.agent} />
                            {air ? (
                              <>
                                <Detail k="Airline" v={r.carrier} />
                                <Detail k="ปลายทาง" v={r.destination} />
                                <Detail k="หีบห่อ" v={fmtNum(r.packages)} />
                                <Detail
                                  k="GW / CW (kg)"
                                  v={`${fmtNum(r.grossKg)} / ${fmtNum(r.chargeKg)}${r.chargeByVolume ? " (คิดตามปริมาตร)" : ""}`}
                                />
                              </>
                            ) : (
                              <>
                                <Detail k="Booking / วันจอง" v={[r.bookingNo, fmtDate(r.bookingDate)].filter(Boolean).join(" · ")} />
                                <Detail k="Liner Booking" v={r.linerBooking} />
                                <Detail k="Carrier" v={r.carrier} />
                                <Detail k="Co-load" v={r.coload} />
                                <Detail k="Vessel" v={r.voyage} />
                                <Detail k="Feeder" v={r.feeder} />
                                <Detail k="Agent Ref." v={r.agentRef} />
                                <Detail k="สินค้า" v={r.commodity} />
                                <Detail k="Port of Loading" v={r.origin} />
                                <Detail k="Discharge Port" v={r.dischargePort} />
                                <Detail k="Destination" v={r.destination} />
                                {r.mode === "SE" && <Detail k="Loading Date" v={r.loadingDate ? fmtDate(r.loadingDate) : ""} />}
                                <Detail k="Customer I/V" v={r.invoiceNo} />
                                <Detail k="Customer P/O" v={r.poNo} />
                                <Detail
                                  k="บริการ"
                                  v={[r.svcTransport && "Transport", r.svcShipping && "Shipping"].filter(Boolean).join(", ")}
                                />
                                <Detail k="ตู้ / LCL" v={containerText(r)} />
                                <Detail k="TEU" v={fmtNum(teuOf(r))} />
                              </>
                            )}
                            <Detail k="CS" v={r.cs} />
                            <Detail k="Sale" v={r.sale} />
                            {r.remark && <Detail k="หมายเหตุ" v={r.remark} />}
                          </dl>
                          {warns.length > 0 && (
                            <ul className="mt-3 text-[11.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 space-y-0.5">
                              {warns.map((w) => (
                                <li key={w}>⚠ {w}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* FOOTER / PAGINATION */}
        <div className="px-4 py-3 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span>
            แสดง <strong className="text-slate-900 tabular-nums">{fmtNum(paged.length)}</strong> จาก{" "}
            <strong className="text-slate-900 tabular-nums">{fmtNum(filtered.length)}</strong> งาน
            {dataset.generatedAt && (
              <span className="text-slate-400"> · ข้อมูลอัปเดต {fmtDate(dataset.generatedAt.slice(0, 10))}</span>
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={curPage <= 1}
              onClick={() => setPage(curPage - 1)}
              className="h-8 px-3 rounded-md border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              ก่อนหน้า
            </button>
            <span className="tabular-nums px-1">
              {curPage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={curPage >= totalPages}
              onClick={() => setPage(curPage + 1)}
              className="h-8 px-3 rounded-md border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
            >
              ถัดไป
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function Th({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return <th className={`px-2 py-2.5 font-semibold whitespace-nowrap ${className}`}>{children}</th>;
}

function Kpi({ label, value, sub, accent, icon }: { label: string; value: string; sub?: string; accent?: boolean; icon?: React.ReactNode }) {
  return (
    <div className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] px-4 py-3.5">
      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-500">
        {icon && <span className="text-slate-400">{icon}</span>}
        {label}
      </div>
      <div className={`mt-1 text-[22px] font-bold tabular-nums ${accent ? "text-[#c2540f]" : "text-slate-900"}`}>{value}</div>
      {sub && <div className="text-[11.5px] text-slate-500 tabular-nums">{sub}</div>}
    </div>
  );
}

function Detail({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] uppercase tracking-wide text-slate-400 font-semibold">{k}</dt>
      <dd className="text-slate-800 break-words">{v || "—"}</dd>
    </div>
  );
}
