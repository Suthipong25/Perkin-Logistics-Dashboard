"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — JOBS TABLE COMPONENT
 * ============================================================================
 * ตารางแสดงรายการงานทั้งหมด (All Shipments Data Table)
 * 
 * ความสามารถหลัก:
 * 1. แถบค้นหาข้อความ (Full-text Search): ค้นหา Job No, ลูกค้า, B/L, MBL/HBL, 
 *    Invoice, หมายเหตุ, CS, และข้อความ Update Status
 * 2. ตัวกรองกลุ่มบริการ (Service Filter): ทั้งหมด, SEA-IMP, AIR-IMP, SEA-EXP, AIR-EXP, FRT
 * 3. ตัวกรองเดือน (Month Filter): ดูงานเฉพาะเดือนตาม ETD
 * 4. ตัวกรองสถานะ (Status Filter): กำลังดำเนินการ, รอเอกสาร, เสร็จสิ้น, ยกเลิก
 * 5. ช่องเลือกกรองงานค้างเกินกำหนด (Overdue Only Checkbox)
 * 6. ตารางแสดงผลที่ละเอียด รองรับการคลิกแถวเพื่อเปิด JobDrawer ตรวจสอบ/แก้ไข
 * 7. ระบบแบ่งหน้า (Client-side Pagination) ครั้งละ 25 รายการ
 * ============================================================================
 */

import React, { useState, useMemo, useRef, useEffect } from "react";
import { JobRecord } from "@/types/dashboard";
import {
  SERVICES,
  MONTH_FILTER_OPTIONS,
  fmtNum,
  fmtDate,
  serviceMeta,
  statusMeta,
  getJobMonth,
  daysOpen,
  isOpen,
  classifyJob,
  parseUpdateStatus,
  isExportJob,
  jobDeadline,
} from "@/lib/dashboard-helpers";
import { Search, Layers, Plane, Ship, X, ChevronDown, Check } from "lucide-react";
import { ShipmentKpiCards } from "./overview/ShipmentKpiCards";
import { DailyCompleteCard, DailyCompletePanel, DayStat } from "./overview/DailyComplete";
import {
  buildCompletedLog,
  completedDateOf,
  CompletedInfo,
  fmtDayShort,
  isShipmentJob,
  StageLogItem,
  todayBangkok,
} from "@/lib/completion";
import ColumnFilter, { countOptions, FilterOptions, FilterText } from "./ColumnFilter";

/**
 * ลำดับกลุ่มหมวดงานตามที่ผู้ใช้งานกำหนด: SHAI -> SHSE -> SHSI -> SHAE -> อื่นๆ
 * (รองรับรหัสย่อ AI, SE, SI, AE ให้จัดเข้าหมวดเดียวกัน)
 */
const PREFIX_ORDER: Record<string, number> = {
  SHAI: 1,
  AI: 1,
  SHSE: 2,
  SE: 2,
  SHSI: 3,
  SI: 3,
  SHAE: 4,
  AE: 4,
  SHT: 5,
  TS: 5,
};

/**
 * แยกองค์ประกอบรหัสงาน เช่น "SHAI26010001" -> { prefixRank: 1, prefix: "SHAI", year: 26, month: 1, seq: 1 }
 */
function parseJobNo(jobNo: string | undefined) {
  const raw = String(jobNo || "").trim().toUpperCase();
  const m = raw.match(/^([A-Z]+)(\d{2})(\d{2})(\d+)$/);
  if (!m) {
    return { prefixRank: 99, prefix: raw, year: 99, month: 99, seq: 999999 };
  }
  const prefix = m[1];
  return {
    prefixRank: PREFIX_ORDER[prefix] ?? 90,
    prefix,
    year: parseInt(m[2], 10),
    month: parseInt(m[3], 10),
    seq: parseInt(m[4], 10),
  };
}

const NO_CS = "__NONE__";

const normalizeCsName = (val?: string | null): string => {
  const cleaned = String(val || "").replace(/\s+/g, " ").trim();
  return !cleaned || cleaned === "-" || cleaned === "—" ? "" : cleaned;
};

const matchesCsSet = (j: JobRecord, csSet: Set<string>): boolean => {
  const cs = normalizeCsName(j.csName);
  return cs ? csSet.has(cs) : csSet.has(NO_CS);
};

/* ============================================================================
 * PROPS INTERFACE
 * ============================================================================ */
export interface JobsTableProps {
  /** รายการงานทั้งหมดจาก SharePoint */
  jobs: JobRecord[];
  /** ตัวกรองเดือนปัจจุบัน */
  monthFilter: string;
  /** ฟังก์ชันเปลี่ยนตัวกรองเดือน */
  setMonthFilter: (m: string) => void;
  /** ฟังก์ชันเมื่อคลิกเลือกงานเพื่อเปิด Drawer */
  onSelectJobNo: (jobNo: string, id?: string) => void;
  /** ตัวเลือกเปิดการกรองเฉพาะงานเกินกำหนดตั้งแต่เริ่มต้น */
  initialOverdueOnly?: boolean;
  /** ตัวกรองขั้นตอนศุลกากรเริ่มต้น ("all" | "0109" | "0209" | "0309" | "0409") */
  initialCustomsFilter?: string;
  /** รหัสงานที่เพิ่งได้รับการแก้ไขหรืออัปเดต (เพื่อแสดง Flash Highlight) */
  highlightedJobNo?: string | null;
}

/* ============================================================================
 * FWD SYSTEM STATUS DEFINITIONS
 * สถานะงานชิปเมนต์หลักตามระบบ FWD System
 * ============================================================================ */
const FWD_STATUS_STEPS = [
  {
    code: "Booking",
    name: "Job Booking Request",
    desc: "งานที่อยู่ระหว่างคำขอเปิดงาน / จองระวางเรือ-เครื่องบิน",
    activeBg: "bg-[#8b5cf6] border-[#8b5cf6] text-white",
    inactiveBorder: "border-[#8b5cf6]/30 text-[#6d28d9] hover:bg-[#f5f3ff]",
    badgeInactive: "bg-[#ede9fe] text-[#6d28d9]",
    dotColor: "bg-[#8b5cf6]",
  },
  {
    code: "Control",
    name: "Job Control",
    desc: "กำลังดำเนินการ",
    activeBg: "bg-[#0284c7] border-[#0284c7] text-white",
    inactiveBorder: "border-[#0284c7]/30 text-[#0369a1] hover:bg-[#f0f9ff]",
    badgeInactive: "bg-[#e0f2fe] text-[#0369a1]",
    dotColor: "bg-[#0284c7]",
  },
  {
    code: "Waiting",
    name: "Job Waiting",
    desc: "รอเอกสารปล่อยสินค้า / ตรวจปล่อย รอเตรียมเอกสารวางบิล",
    activeBg: "bg-[#f56a22] border-[#f56a22] text-white",
    inactiveBorder: "border-[#f56a22]/30 text-[#c2410c] hover:bg-[#fff7ed]",
    badgeInactive: "bg-[#fff1e8] text-[#c2410c]",
    dotColor: "bg-[#f56a22]",
  },
  {
    code: "Completed",
    name: "Job Complete",
    desc: "งานที่ปิดงานและจัดส่งสมบูรณ์เรียบร้อย",
    activeBg: "bg-[#0d7a5f] border-[#0d7a5f] text-white",
    inactiveBorder: "border-[#0d7a5f]/30 text-[#0d7a5f] hover:bg-[#e6f5f0]",
    badgeInactive: "bg-[#e6f5f0] text-[#0d7a5f]",
    dotColor: "bg-[#0d7a5f]",
  },
  {
    code: "Cancelled",
    name: "Job Cancelled",
    desc: "งานที่ถูกยกเลิก",
    activeBg: "bg-[#64748b] border-[#64748b] text-white",
    inactiveBorder: "border-[#64748b]/30 text-[#475569] hover:bg-slate-100",
    badgeInactive: "bg-slate-100 text-[#475569]",
    dotColor: "bg-[#64748b]",
  },
];

export default function JobsTable({
  jobs,
  monthFilter,
  setMonthFilter,
  onSelectJobNo,
  initialOverdueOnly = false,
  initialCustomsFilter = "all",
  highlightedJobNo = null,
}: JobsTableProps) {
  /* ==========================================================================
   * 1. LOCAL FILTER STATE
   * ========================================================================== */
  // คำค้นหาในตาราง
  const [q, setQ] = useState("");
  // กรองตามบริการ ("all" หรือชื่อบริการ)
  const [serviceFilter, setServiceFilter] = useState<string>("all");
  // กรองตามเดือนแบบ Checklist (เลือกได้หลายเดือน; ว่าง = ทุกเดือน)
  const [selectedMonths, setSelectedMonths] = useState<string[]>(() =>
    monthFilter && monthFilter !== "all" ? [monthFilter] : []
  );
  const [monthDropdownOpen, setMonthDropdownOpen] = useState(false);
  const monthDropdownRef = useRef<HTMLDivElement>(null);

  // กรองตามผู้นำเข้า / ส่งออก (รองรับการเลือกหลายบริษัทแบบ Checklist; ว่าง = ทั้งหมด)
  const [selectedCustomers, setSelectedCustomers] = useState<string[]>([]);
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  // กรองตามผู้ดูแลงาน CS (เลือกได้หลายคนแบบ Checklist; ว่าง = ทั้งหมด)
  const [selectedCs, setSelectedCs] = useState<string[]>([]);
  const [csDropdownOpen, setCsDropdownOpen] = useState(false);
  const csDropdownRef = useRef<HTMLDivElement>(null);

  // ซิงก์เฉพาะเมื่อผู้ใช้เปลี่ยนเดือนจากแถบด้านบนของหน้า Overview
  useEffect(() => {
    setSelectedMonths(monthFilter && monthFilter !== "all" ? [monthFilter] : []);
    setPageNum(1);
  }, [monthFilter]);

  // ปิดเมนู Checklist เมื่อคลิกด้านนอกหรือกดปุ่ม Escape (รวมศูนย์ใน Effect เดียว)
  useEffect(() => {
    if (!monthDropdownOpen && !customerDropdownOpen && !csDropdownOpen) return;
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (monthDropdownRef.current && !monthDropdownRef.current.contains(target)) {
        setMonthDropdownOpen(false);
      }
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(target)) {
        setCustomerDropdownOpen(false);
      }
      if (csDropdownRef.current && !csDropdownRef.current.contains(target)) {
        setCsDropdownOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMonthDropdownOpen(false);
        setCustomerDropdownOpen(false);
        setCsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [monthDropdownOpen, customerDropdownOpen, csDropdownOpen]);

  const toggleMonth = (key: string) => {
    setSelectedMonths((prev) =>
      prev.includes(key) ? prev.filter((m) => m !== key) : [...prev, key]
    );
    setPageNum(1);
  };

  const toggleCustomer = (name: string) => {
    setSelectedCustomers((prev) =>
      prev.includes(name) ? prev.filter((c) => c !== name) : [...prev, name]
    );
    setPageNum(1);
  };

  const toggleCs = (cs: string) => {
    setSelectedCs((prev) =>
      prev.includes(cs) ? prev.filter((c) => c !== cs) : [...prev, cs]
    );
    setPageNum(1);
  };
  // กรองตามสถานะ ("all", "Control", "Waiting", "Completed", "Cancelled")
  const [statusFilter, setStatusFilter] = useState<string>("all");
  // กรองตามขั้นตอนพิธีการศุลกากร ("all", "0109", "0209", "0309", "0409")
  const [customsFilter, setCustomsFilter] = useState<string>(initialCustomsFilter);
  // เฉพาะงานที่เลยกำหนด ETD หรือไม่
  const [overdueOnly, setOverdueOnly] = useState(initialOverdueOnly);
  // กรองเฉพาะคอลัมน์ Job No (เลขงานหรือเลข Join)
  const [jobNoFilter, setJobNoFilter] = useState("");
  // การเรียงลำดับ เลือกจากช่อง "เรียงตาม" (หัวคอลัมน์ใช้กรอง)
  const [sortCol, setSortCol] = useState<"jobNo" | "customer" | "etd">("jobNo");
  const [jobSortDir, setJobSortDir] = useState<"asc" | "desc">("desc");
  // เลือกดูตามวันกำหนด: ETD = งาน Export, ETA = งาน Import
  const [dateMode, setDateMode] = useState<"all" | "etd" | "eta">("all");
  // หน้าปัจจุบัน
  const [pageNum, setPageNum] = useState(1);

  // กรองเฉพาะงานที่ปิด (Job Complete) ในวันที่เลือก (YYYY-MM-DD) จากการ์ด/แผงรายวัน
  const [completedDay, setCompletedDay] = useState<string | null>(null);
  const [stageLog, setStageLog] = useState<StageLogItem[]>([]);
  const [today, setToday] = useState(() => todayBangkok());
  useEffect(() => {
    let alive = true;
    setToday(todayBangkok());
    fetch("/api/stage-log", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && Array.isArray(d?.entries)) setStageLog(d.entries);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [jobs]);

  // id งาน → วันที่ปิดงาน (เฉพาะงาน Shipment ที่สถานะ Completed)
  const completedMap = useMemo(() => {
    const log = buildCompletedLog(stageLog);
    const map = new Map<string, CompletedInfo>();
    for (const j of jobs) {
      if (!isShipmentJob(j)) continue;
      const info = completedDateOf(j, log);
      if (info) map.set(String(j.id || ""), info);
    }
    return map;
  }, [jobs, stageLog]);

  const selectCompletedDay = (day: string | null) => {
    setCompletedDay(day);
    if (day) {
      setOverdueOnly(false);
      setStatusFilter("all");
    }
    setPageNum(1);
  };
  const pageSize = 25;

  const hasActiveFilters =
    Boolean(q.trim()) ||
    Boolean(jobNoFilter.trim()) ||
    serviceFilter !== "all" ||
    selectedMonths.length > 0 ||
    selectedCustomers.length > 0 ||
    selectedCs.length > 0 ||
    statusFilter !== "all" ||
    customsFilter !== "all" ||
    dateMode !== "all" ||
    overdueOnly ||
    completedDay !== null;

  // งาน Import (SEA/AIR Import, เลขงาน SI/AI) — ไม่รวมแถว Transport
  const isImportJob = (j: JobRecord) =>
    !isExportJob(j) && j.service !== "Transport" &&
    ((j.service || "").includes("Import") || /^(SH)?(SI|AI)/i.test(j.jobNo || ""));

  const clearAllFilters = () => {
    setQ("");
    setJobNoFilter("");
    setServiceFilter("all");
    setSelectedMonths([]);
    setMonthFilter("all");
    setSelectedCustomers([]);
    setSelectedCs([]);
    setStatusFilter("all");
    setCustomsFilter("all");
    setDateMode("all");
    setOverdueOnly(false);
    setCompletedDay(null);
    setPageNum(1);
  };

  const dateModeCounts = useMemo(() => {
    let etd = 0;
    let eta = 0;
    for (const j of jobs) {
      if (isExportJob(j)) etd++;
      else if (isImportJob(j)) eta++;
    }
    return { etd, eta };
  }, [jobs]);

  /* ==========================================================================
   * 0.9 MONTH OPTIONS WITH COUNTS (MEMOIZED)
   * รายการเดือนพร้อมจำนวนงานตามบริการที่เลือก
   * ========================================================================== */
  const monthOptions = useMemo(() => {
    let baseList = jobs;
    if (serviceFilter !== "all") {
      baseList = baseList.filter((j) => j.service === serviceFilter);
    }
    const counts = new Map<string, number>();
    for (const j of baseList) {
      const m = getJobMonth(j);
      if (m) counts.set(m, (counts.get(m) || 0) + 1);
    }
    return MONTH_FILTER_OPTIONS.filter((m) => m.key !== "all").map((m) => ({
      ...m,
      count: counts.get(m.key) || 0,
    }));
  }, [jobs, serviceFilter]);

  /* ==========================================================================
   * 1.0 CUSTOMER / IMPORTER OPTIONS (MEMOIZED)
   * รายชื่อผู้นำเข้า / ส่งออกตามบริบทเดือนและบริการที่เลือก
   * ========================================================================== */
  const normalizeTraderName = (val?: string | null): string => {
    const cleaned = String(val || "").replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned === "-" || cleaned === "—" || cleaned === "ลูกค้าใหม่") {
      return "";
    }
    return cleaned;
  };

  const getJobTraderName = (j: JobRecord): string =>
    normalizeTraderName(j.consignee) || normalizeTraderName(j.customer);

  const customerOptions = useMemo(() => {
    // ไม่กรองตาม selectedMonths เพื่อให้ทุกบริษัทปรากฏในช่องค้นหาเสมอ
    let baseList = jobs;
    if (serviceFilter !== "all") {
      baseList = baseList.filter((j) => j.service === serviceFilter);
    }
    const map = new Map<string, number>();
    for (const j of baseList) {
      const c = getJobTraderName(j);
      if (c) {
        map.set(c, (map.get(c) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "th"));
  }, [jobs, serviceFilter]);

  const filteredCustomerOptions = useMemo(() => {
    const qNorm = customerSearch.replace(/\s+/g, " ").trim().toLowerCase();
    if (!qNorm) return customerOptions;
    return customerOptions.filter((c) =>
      c.name.replace(/\s+/g, " ").toLowerCase().includes(qNorm)
    );
  }, [customerOptions, customerSearch]);

  const allVisibleCustomersSelected =
    filteredCustomerOptions.length > 0 &&
    filteredCustomerOptions.every((c) => selectedCustomers.includes(c.name));

  const selectAllVisibleCustomers = () => {
    const visibleNames = filteredCustomerOptions.map((c) => c.name);
    setSelectedCustomers((prev) => Array.from(new Set([...prev, ...visibleNames])));
    setPageNum(1);
  };

  // รายชื่อผู้ดูแลงาน CS พร้อมจำนวนงานตามเดือนและบริการที่เลือก
  const csOptions = useMemo(() => {
    const mSet = selectedMonths.length > 0 ? new Set(selectedMonths) : null;
    const baseList = jobs.filter(
      (j) =>
        (!mSet || mSet.has(getJobMonth(j) || "")) &&
        (serviceFilter === "all" || j.service === serviceFilter)
    );
    const opts = countOptions(baseList.map((j) => normalizeCsName(j.csName)));
    const noneCount = baseList.filter((j) => !normalizeCsName(j.csName)).length;
    return noneCount > 0 ? [...opts, { key: NO_CS, label: "ไม่ระบุ CS", count: noneCount }] : opts;
  }, [jobs, selectedMonths, serviceFilter]);

  // จำนวนงานต่อบริการ (ตามเดือนที่เลือก) สำหรับตัวกรองหัวคอลัมน์ "บริการ"
  const serviceOptions = useMemo(() => {
    const mSet = selectedMonths.length > 0 ? new Set(selectedMonths) : null;
    const counts = new Map<string, number>();
    for (const j of jobs) {
      if (mSet && !mSet.has(getJobMonth(j) || "")) continue;
      counts.set(j.service, (counts.get(j.service) || 0) + 1);
    }
    return SERVICES.map((s) => ({ key: s.key, label: `${s.name} (${s.code})`, count: counts.get(s.key) || 0 }));
  }, [jobs, selectedMonths]);

  /* ==========================================================================
   * 1.1 FWD SYSTEM STATUS COUNTS (MEMOIZED)
   * คำนวณจำนวนงานในแต่ละสถานะ FWD System ตามบริบทเดือน บริการ และลูกค้าที่เลือก
   * Flow: Job Booking Request > Job Control > Job Waiting > Job Complete
   * ========================================================================== */
  const fwdCounts = useMemo(() => {
    let baseList = jobs;
    if (completedDay) {
      baseList = baseList.filter((j) => completedMap.get(String(j.id || ""))?.date === completedDay);
    } else if (selectedMonths.length > 0) {
      const mSet = new Set(selectedMonths);
      baseList = baseList.filter((j) => mSet.has(getJobMonth(j) || ""));
    }
    if (serviceFilter !== "all") {
      baseList = baseList.filter((j) => j.service === serviceFilter);
    }
    if (selectedCustomers.length > 0) {
      const targetSet = new Set(
        selectedCustomers.map((c) => normalizeTraderName(c).toLowerCase()).filter(Boolean)
      );
      baseList = baseList.filter((j) => {
        const c1 = normalizeTraderName(j.consignee).toLowerCase();
        const c2 = normalizeTraderName(j.customer).toLowerCase();
        return targetSet.has(c1) || targetSet.has(c2);
      });
    }
    if (selectedCs.length > 0) {
      const csSet = new Set(selectedCs);
      baseList = baseList.filter((j) => matchesCsSet(j, csSet));
    }
    // เปิด "เฉพาะงานเกินกำหนด" → นับเฉพาะงานค้างที่เลยกำหนด (เหมือนตาราง)
    if (overdueOnly) {
      baseList = baseList.filter((j) => {
        const a = daysOpen(j);
        return isOpen(j) && a !== null && a > 0;
      });
    }

    const counts: Record<string, number> = {
      all: baseList.length,
      Booking: 0,
      Control: 0,
      Waiting: 0,
      Completed: 0,
      Cancelled: 0,
    };

    for (const j of baseList) {
      counts[classifyJob(j)]++;
    }
    return counts;
  }, [jobs, selectedMonths, serviceFilter, selectedCustomers, selectedCs, overdueOnly, completedDay, completedMap]);

  /* ==========================================================================
   * 1.2 JOB COMPLETE รายวัน — งาน Shipment ตามตัวกรองบริการ / ลูกค้า / CS
   * ========================================================================== */
  const dayStats = useMemo(() => {
    const codeOf = new Map<string, string>(SERVICES.map((s) => [s.key.toUpperCase(), s.code]));
    const custSet = selectedCustomers.length
      ? new Set(selectedCustomers.map((c) => normalizeTraderName(c).toLowerCase()).filter(Boolean))
      : null;
    const csSet = selectedCs.length ? new Set(selectedCs) : null;
    const out = new Map<string, DayStat>();
    for (const j of jobs) {
      const info = completedMap.get(String(j.id || ""));
      if (!info) continue;
      if (serviceFilter !== "all" && j.service !== serviceFilter) continue;
      if (custSet) {
        const c1 = normalizeTraderName(j.consignee).toLowerCase();
        const c2 = normalizeTraderName(j.customer).toLowerCase();
        if (!custSet.has(c1) && !custSet.has(c2)) continue;
      }
      if (csSet && !matchesCsSet(j, csSet)) continue;
      const st = out.get(info.date) ?? { total: 0, byService: {}, estimated: 0 };
      st.total += 1;
      if (info.estimated) st.estimated += 1;
      const code = codeOf.get((j.service || "").toUpperCase()) || j.service || "อื่นๆ";
      st.byService[code] = (st.byService[code] || 0) + 1;
      out.set(info.date, st);
    }
    return out;
  }, [jobs, completedMap, serviceFilter, selectedCustomers, selectedCs]);

  /* ==========================================================================
   * 2. FILTERED & SORTED JOBS (MEMOIZED)
   * คำนวณรายการงานที่ผ่านการกรองและเรียงลำดับความสำคัญ
   * ========================================================================== */
  const filteredJobs = useMemo(() => {
    let list = [...jobs];

    // 2.0 กรองตามวันที่ปิดงาน (จากการ์ด/แผงรายวัน) — ข้ามตัวกรองเดือน เพราะเดือนงานอาจต่างจากวันปิด
    if (completedDay) {
      list = list.filter((j) => completedMap.get(String(j.id || ""))?.date === completedDay);
    }

    // 2.1 กรองตามเดือน (รองรับหลายเดือนแบบ Checklist)
    if (!completedDay && selectedMonths.length > 0) {
      const mSet = new Set(selectedMonths);
      list = list.filter((j) => mSet.has(getJobMonth(j) || ""));
    }

    // 2.2 กรองตามกลุ่มบริการ
    if (serviceFilter !== "all") {
      list = list.filter((j) => j.service === serviceFilter);
    }

    // 2.2.0 เลือก ETD (Export) / ETA (Import)
    if (dateMode !== "all") {
      list = list.filter((j) => (dateMode === "etd" ? isExportJob(j) : isImportJob(j)));
    }

    // 2.2.1 กรองตามผู้นำเข้า / ส่งออก (Importer / Customer — รองรับหลายบริษัท)
    if (selectedCustomers.length > 0) {
      const targetSet = new Set(
        selectedCustomers.map((c) => normalizeTraderName(c).toLowerCase()).filter(Boolean)
      );
      list = list.filter((j) => {
        const c1 = normalizeTraderName(j.consignee).toLowerCase();
        const c2 = normalizeTraderName(j.customer).toLowerCase();
        return targetSet.has(c1) || targetSet.has(c2);
      });
    }

    // 2.2.2 กรองตามผู้ดูแลงาน (CS — เลือกได้หลายคน)
    if (selectedCs.length > 0) {
      const csSet = new Set(selectedCs);
      list = list.filter((j) => matchesCsSet(j, csSet));
    }

    // 2.3 กรองตามสถานะ (Job Booking Request > Job Control > Job Waiting > Job Complete)
    if (statusFilter !== "all") {
      list = list.filter((j) => classifyJob(j) === statusFilter);
    }

    // 2.4 กรองตามขั้นตอนพิธีการศุลกากร (e-Customs Pipeline)
    if (customsFilter !== "all") {
      list = list.filter((j) => j.customsStatus === customsFilter);
    }

    // 2.5 กรองเฉพาะงานที่เลยกำหนด ETD
    if (overdueOnly) {
      list = list.filter((j) => {
        const a = daysOpen(j);
        return isOpen(j) && a !== null && a > 0;
      });
    }

    // 2.5.1 กรองจากหัวคอลัมน์ Job No
    const jobKey = jobNoFilter.replace(/\s+/g, "").toUpperCase();
    if (jobKey) {
      list = list.filter((j) =>
        [j.jobNo, j.joinNo].some((v) => String(v || "").replace(/\s+/g, "").toUpperCase().includes(jobKey))
      );
    }

    // 2.6 กรองค้นหาข้อความ (ตัดช่องว่างหน้า-หลัง และรองรับการค้นหา Job No แบบมีหรือไม่มีช่องว่าง)
    const trimmedQ = q.trim();
    if (trimmedQ) {
      const low = trimmedQ.toLowerCase();
      const compactLow = low.replace(/\s+/g, "");
      list = list.filter((j) =>
        [
          j.jobNo,
          j.joinNo,
          j.customer,
          j.consignee,
          j.bl,
          j.mbl,
          j.hbl,
          j.declarationNo,
          j.referenceNo,
          j.invoiceNo,
          j.commodity,
          j.csName,
          j.carrier,
          j.vessel,
          j.feeder,
          j.flightNo,
          j.linerBooking,
          j.pol,
          j.pod,
          j.terminal,
          j.shed,
          j.depoPort,
          j.placeOfDelivery,
          j.updateStatus,
        ].some((v) => {
          const str = String(v || "").toLowerCase();
          return (
            str.includes(low) ||
            (compactLow.length >= 4 && str.replace(/\s+/g, "").includes(compactLow))
          );
        })
      );
    }

    // 2.7 เรียงลำดับตามช่อง "เรียงตาม" (Job No / ผู้นำเข้า-ส่งออก / ETD)
    const dir = jobSortDir === "asc" ? 1 : -1;
    const compareJobNo = (a: JobRecord, b: JobRecord, d: number) => {
      const pa = parseJobNo(a.jobNo);
      const pb = parseJobNo(b.jobNo);
      if (pa.prefixRank !== pb.prefixRank) return pa.prefixRank - pb.prefixRank;
      if (pa.year !== pb.year) return (pa.year - pb.year) * d;
      if (pa.month !== pb.month) return (pa.month - pb.month) * d;
      if (pa.seq !== pb.seq) return (pa.seq - pb.seq) * d;
      if (pa.prefix !== pb.prefix) return pb.prefix.localeCompare(pa.prefix);
      return String(b.jobNo || "").localeCompare(String(a.jobNo || ""));
    };

    list.sort((a, b) => {
      if (sortCol === "customer") {
        const ca = (a.consignee || a.customer || "").trim();
        const cb = (b.consignee || b.customer || "").trim();
        if (ca !== cb) {
          if (!ca || ca === "—") return 1;
          if (!cb || cb === "—") return -1;
          return ca.localeCompare(cb, "th") * dir;
        }
        return compareJobNo(a, b, -1);
      }
      if (sortCol === "etd") {
        // วันกำหนดของงาน: Export = ETD, Import = ETA
        const ea = String(jobDeadline(a).date || "").slice(0, 10);
        const eb = String(jobDeadline(b).date || "").slice(0, 10);
        if (ea !== eb) {
          if (!ea) return 1;
          if (!eb) return -1;
          return ea.localeCompare(eb) * dir;
        }
        return compareJobNo(a, b, -1);
      }
      return compareJobNo(a, b, dir);
    });

    return list;
  }, [jobs, selectedMonths, serviceFilter, selectedCustomers, selectedCs, statusFilter, customsFilter, overdueOnly, q, jobNoFilter, sortCol, jobSortDir, dateMode, completedDay, completedMap]);

  // คำนวณจำนวนหน้าทั้งหมด
  const totalPages = Math.max(1, Math.ceil(filteredJobs.length / pageSize));

  /* ==========================================================================
   * 3. RENDER UI
   * ========================================================================== */
  return (
    <div className="space-y-6">
    <ShipmentKpiCards
      jobs={jobs}
      months={selectedMonths}
      onShowOverdue={() => {
        setCompletedDay(null);
        setOverdueOnly(true);
      }}
      extra={
        <DailyCompleteCard stats={dayStats} today={today} selectedDay={completedDay} onSelectDay={selectCompletedDay} />
      }
    />
    <DailyCompletePanel stats={dayStats} today={today} selectedDay={completedDay} onSelectDay={selectCompletedDay} />
    <section className="bg-white rounded-[12px] border border-[#dce2e8] shadow-xs">
      {/* --------------------------------------------------------------------
       * TOOLBAR: ค้นหา, กรองบริการ, กรองเดือน, กรองสถานะ, และกรองงานเกินกำหนด
       * -------------------------------------------------------------------- */}
      <div className="p-4 border-b border-[#dce2e8] flex flex-wrap items-center gap-3">
        {/* ช่องค้นหาด่วน */}
        <div className="relative w-full sm:w-[280px]">
          <Search className="w-4 h-4 text-[#6e7e91] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            aria-label="ค้นหาตาม Job No, ลูกค้า หรือ B/L"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPageNum(1);
            }}
            placeholder="ค้นหา Job No, ลูกค้า, B/L…"
            className="w-full h-9 pl-9 pr-3 rounded-[6px] border border-[#c5cfd9] text-[13.5px] outline-none focus:border-[#f56a22]"
          />
        </div>

        {/* ปุ่มเลือกกลุ่มบริการ (Segmented Buttons) */}
        <div className="inline-flex rounded-[6px] border border-[#c5cfd9] overflow-hidden text-[12.5px] font-medium">
          <button
            onClick={() => {
              setServiceFilter("all");
              setPageNum(1);
            }}
            className={`px-3 h-9 ${
              serviceFilter === "all"
                ? "bg-[#071a2f] text-white"
                : "bg-white text-[#526275] hover:bg-slate-50"
            }`}
          >
            ทั้งหมด
          </button>
          {SERVICES.map((s) => (
            <button
              key={s.key}
              onClick={() => {
                setServiceFilter(s.key);
                setPageNum(1);
              }}
              className={`px-3 h-9 border-l border-[#dce2e8] font-mono text-xs ${
                serviceFilter === s.key
                  ? "bg-[#071a2f] text-white"
                  : "bg-white text-[#526275] hover:bg-slate-50"
              }`}
            >
              {s.code}
            </button>
          ))}
        </div>

        {/* ดรอปดาวน์เลือกเดือนแบบ Checklist (เลือกได้หลายเดือน) */}
        <div className="relative" ref={monthDropdownRef}>
          <button
            type="button"
            onClick={() => setMonthDropdownOpen((v) => !v)}
            aria-expanded={monthDropdownOpen}
            aria-haspopup="listbox"
            aria-label="กรองตามเดือน (เลือกได้หลายเดือน)"
            className={`h-9 px-3 rounded-lg border text-xs font-semibold outline-none inline-flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              selectedMonths.length > 0
                ? "border-[#0284c7] bg-[#f0f9ff] text-[#0369a1] ring-1 ring-[#0284c7]"
                : "border-[#c5cfd9] bg-white text-[#073766] hover:border-slate-400"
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
                      setMonthFilter("all");
                      setPageNum(1);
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

        {/* ดรอปดาวน์กรองผู้นำเข้า / ส่งออก แบบ Checklist (เลือกได้หลายบริษัท) */}
        <div className="relative" ref={customerDropdownRef}>
          <button
            type="button"
            onClick={() => setCustomerDropdownOpen((v) => !v)}
            aria-expanded={customerDropdownOpen}
            aria-haspopup="listbox"
            aria-label="กรองตามผู้นำเข้า / ส่งออก (เลือกได้หลายรายการ)"
            className={`h-9 px-3 max-w-[270px] rounded-lg border text-xs font-medium outline-none inline-flex items-center justify-between gap-2 transition-colors cursor-pointer ${
              selectedCustomers.length > 0
                ? "border-[#0284c7] bg-[#f0f9ff] text-[#0369a1] font-semibold ring-1 ring-[#0284c7]"
                : "border-slate-200 bg-white text-slate-800 hover:border-slate-300 focus-visible:border-[#073766]"
            }`}
          >
            <span className="truncate">
              {selectedCustomers.length === 0
                ? `ผู้นำเข้า / ส่งออกทั้งหมด (${customerOptions.length})`
                : selectedCustomers.length === 1
                ? selectedCustomers[0]
                : `เลือกแล้ว ${selectedCustomers.length} บริษัท`}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                customerDropdownOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {customerDropdownOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-50 w-[330px] max-w-[90vw] rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
              <div className="p-2 border-b border-slate-100 bg-slate-50/70 space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="ค้นหาชื่อบริษัทผู้นำเข้า / ส่งออก…"
                    aria-label="ค้นหาชื่อบริษัทผู้นำเข้า / ส่งออก"
                    className="w-full h-8 pl-8 pr-2.5 rounded-md border border-slate-200 bg-white text-xs text-slate-800 outline-none focus:border-[#0284c7]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2 px-1 text-[11px]">
                  <span className="text-slate-500 font-medium tabular-nums">
                    เลือกได้หลายบริษัท ({selectedCustomers.length}/{customerOptions.length})
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {!allVisibleCustomersSelected && filteredCustomerOptions.length > 0 && (
                      <button
                        type="button"
                        onClick={selectAllVisibleCustomers}
                        className="text-[#0284c7] hover:underline font-semibold cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7]"
                      >
                        {customerSearch.trim()
                          ? `เลือกทั้งหมด (${filteredCustomerOptions.length})`
                          : "เลือกทั้งหมด"}
                      </button>
                    )}
                    {selectedCustomers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomers([]);
                          setPageNum(1);
                        }}
                        className="text-slate-500 hover:text-slate-800 hover:underline font-semibold cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766]"
                      >
                        ล้างทั้งหมด
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="max-h-[280px] overflow-y-auto divide-y divide-slate-50 p-1" role="listbox" aria-multiselectable="true">
                {filteredCustomerOptions.map((c) => {
                    const checked = selectedCustomers.includes(c.name);
                    return (
                      <button
                        key={c.name}
                        type="button"
                        role="option"
                        aria-selected={checked}
                        onClick={() => toggleCustomer(c.name)}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-md text-xs text-left cursor-pointer select-none transition-colors ${
                          checked
                            ? "bg-[#f0f9ff] text-[#0369a1] font-semibold"
                            : "text-slate-700 hover:bg-slate-50"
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
                          <span className="truncate" title={c.name}>
                            {c.name}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                          {c.count}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* ป้ายแสดงสถานะตัวกรองผู้นำเข้า/ส่งออก พร้อมปุ่มล้างแต่ละรายการ */}
        {selectedCustomers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedCustomers.slice(0, 3).map((cust) => (
              <div
                key={cust}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800"
              >
                <span className="font-semibold truncate max-w-[150px]" title={cust}>
                  {cust}
                </span>
                <button
                  type="button"
                  onClick={() => toggleCustomer(cust)}
                  title={`นำ ${cust} ออกจากการกรอง`}
                  aria-label={`นำ ${cust} ออกจากการกรอง`}
                  className="w-4 h-4 rounded hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            {selectedCustomers.length > 3 && (
              <span className="px-2 py-1 rounded-md bg-slate-100 border border-slate-200 text-xs font-mono font-semibold text-slate-600">
                +{selectedCustomers.length - 3}
              </span>
            )}
            {selectedCustomers.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomers([]);
                  setPageNum(1);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 underline px-1 cursor-pointer"
              >
                ล้างทั้งหมด
              </button>
            )}
          </div>
        )}

        {/* ดรอปดาวน์กรองผู้ดูแลงาน CS แบบ Checklist (เลือกได้หลายคน) */}
        <div className="relative" ref={csDropdownRef}>
          <button
            type="button"
            onClick={() => setCsDropdownOpen((v) => !v)}
            aria-expanded={csDropdownOpen}
            aria-haspopup="listbox"
            aria-label="กรองตามผู้ดูแลงาน CS (เลือกได้หลายคน)"
            className={`h-9 px-3 max-w-[240px] rounded-lg border text-xs font-medium outline-none inline-flex items-center justify-between gap-2 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-[#073766] ${
              selectedCs.length > 0
                ? "border-[#0284c7] bg-[#f0f9ff] text-[#0369a1] font-semibold ring-1 ring-[#0284c7]"
                : "border-slate-200 bg-white text-slate-800 hover:border-slate-300"
            }`}
          >
            <span className="truncate">
              {selectedCs.length === 0
                ? `CS ทั้งหมด (${csOptions.length})`
                : selectedCs.length === 1
                ? `CS: ${csOptions.find((o) => o.key === selectedCs[0])?.label || (selectedCs[0] === NO_CS ? "ไม่ระบุ CS" : selectedCs[0])}`
                : `CS: เลือกแล้ว ${selectedCs.length} คน`}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                csDropdownOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {csDropdownOpen && (
            <div className="absolute left-0 top-full mt-1.5 z-50 w-[290px] max-w-[90vw] rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden text-xs text-slate-700">
              <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 font-medium tabular-nums">
                  แสดงงานตาม CS ({selectedCs.length}/{csOptions.length})
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedCs.length < csOptions.length && csOptions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCs(csOptions.map((o) => o.key));
                        setPageNum(1);
                      }}
                      className="text-[#0284c7] hover:underline font-semibold cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7]"
                    >
                      เลือกทั้งหมด
                    </button>
                  )}
                  {selectedCs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCs([]);
                        setPageNum(1);
                      }}
                      className="text-slate-500 hover:text-slate-800 hover:underline font-semibold cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766]"
                    >
                      ล้างทั้งหมด
                    </button>
                  )}
                </div>
              </div>
              <FilterOptions
                searchable
                options={csOptions}
                selected={selectedCs}
                onToggle={toggleCs}
              />
            </div>
          )}
        </div>

        {/* ตัวเลือกเฉพาะงานเกินกำหนด ETD */}
        <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer select-none hover:bg-slate-50 transition-colors">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => {
              setOverdueOnly(e.target.checked);
              setPageNum(1);
            }}
            className="w-3.5 h-3.5 accent-[#f56a22] rounded cursor-pointer"
          />
          <span>เฉพาะเกินกำหนด</span>
        </label>

        {/* ตัวกรองวันที่ปิดงาน (ตั้งจากการ์ด/แผงรายวัน) */}
        {completedDay && (
          <button
            type="button"
            onClick={() => selectCompletedDay(null)}
            aria-label="ยกเลิกตัวกรองวันที่ปิดงาน"
            className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>ปิดงาน {fmtDayShort(completedDay)}</span>
            <X className="w-3.5 h-3.5" />
          </button>
        )}

        {/* ปุ่มล้างตัวกรองทั้งหมด (1 คลิก) */}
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

        {/* Dropdown เลือกเรียงลำดับ & จำนวนงานที่พบ */}
        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-500 font-medium">เรียงตาม:</span>
            <select
              aria-label="เรียงลำดับรายการงาน"
              value={`${sortCol}_${jobSortDir}`}
              onChange={(e) => {
                const [col, dir] = e.target.value.split("_") as [
                  "jobNo" | "customer" | "etd",
                  "asc" | "desc"
                ];
                setSortCol(col);
                setJobSortDir(dir);
                setPageNum(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] outline-none focus:border-[#f56a22] focus:ring-1 focus:ring-[#f56a22] cursor-pointer"
            >
              <option value="jobNo_desc">ใหม่สุดก่อน (Job No)</option>
              <option value="jobNo_asc">เก่าสุดก่อน (Job No)</option>
              <option value="customer_asc">ชื่อลูกค้า (A-Z / ก-ฮ)</option>
              <option value="etd_asc">ETD/ETA เก่าสุดก่อน</option>
              <option value="etd_desc">ETD/ETA ล่าสุดก่อน</option>
            </select>
          </div>

          <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
            พบ <strong className="text-slate-900 num font-bold">{fmtNum(filteredJobs.length)}</strong> งาน
          </span>
        </div>
      </div>

      {/* --------------------------------------------------------------------
       * FWD SYSTEM STATUS FILTER BAR: ตัวกรองด่วนตามสถานะ FWD System
       * -------------------------------------------------------------------- */}
      <div className="px-4 py-2.5 bg-[#f8fafc] border-b border-[#dce2e8] flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-[#073766] flex items-center gap-1.5 mr-1 select-none">
          <Layers className="w-3.5 h-3.5 text-[#073766]" />
          <span>สถานะ FWD System:</span>
        </span>

        {/* ปุ่ม ทั้งหมด */}
        <button
          type="button"
          onClick={() => {
            setStatusFilter("all");
            setPageNum(1);
          }}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-[background-color,border-color,color,box-shadow] duration-150 ease-out text-xs font-medium cursor-pointer ${
            statusFilter === "all"
              ? "bg-[#071a2f] border-[#071a2f] text-white shadow-sm font-semibold"
              : "bg-white border-[#dce2e8] text-[#526275] hover:bg-slate-100 hover:text-[#102238]"
          }`}
        >
          <span>ทั้งหมด</span>
          <span
            className={`px-1.5 py-0.2 text-[11px] rounded-md font-mono font-semibold ${
              statusFilter === "all"
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-[#526275]"
            }`}
          >
            {fmtNum(fwdCounts.all)}
          </span>
        </button>

        {FWD_STATUS_STEPS.map((step) => {
          const isActive = statusFilter === step.code;
          const count = fwdCounts[step.code] || 0;
          return (
            <button
              key={step.code}
              type="button"
              onClick={() => {
                setStatusFilter(isActive ? "all" : step.code);
                setPageNum(1);
              }}
              title={`${step.desc} (คลิกเพื่อกรอง / คลิกซ้ำเพื่อยกเลิก)`}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-[background-color,border-color,color,box-shadow] duration-150 ease-out text-xs font-medium cursor-pointer ${
                isActive
                  ? `${step.activeBg} shadow-sm font-semibold`
                  : `bg-white ${step.inactiveBorder}`
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isActive ? "bg-white" : step.dotColor
                }`}
              />
              <span>{step.name}</span>
              <span
                className={`px-1.5 py-0.2 text-[11px] rounded-md font-mono font-semibold ${
                  isActive ? "bg-white/25 text-white" : step.badgeInactive
                }`}
              >
                {fmtNum(count)}
              </span>
            </button>
          );
        })}

        {/* แสดงคำอธิบายของสถานะที่เลือกอยู่ */}
        {statusFilter !== "all" && (
          <span className="ml-auto text-[11.5px] text-[#9a3412] font-medium bg-[#fff7ed] px-2.5 py-1 rounded-lg border border-[#fed7aa] hidden md:inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c]" />
            {statusFilter === "Booking" && "Job Booking Request: คำขอเปิดงาน / จองระวางเรือ-เครื่องบิน"}
            {statusFilter === "Control" && "Job Control: อยู่ระหว่างควบคุมและดำเนินงานขนส่ง"}
            {statusFilter === "Waiting" && "Job Waiting: รอเอกสาร / รอตรวจสอบ / รอปล่อยสินค้า"}
            {statusFilter === "Completed" && "Job Complete: ปิดงานและจัดส่งสมบูรณ์เรียบร้อย"}
            {statusFilter === "Cancelled" && "Job Cancelled: งานที่ถูกยกเลิก"}
          </span>
        )}
      </div>

      {/* --------------------------------------------------------------------
       * TABLE VIEW: แสดงข้อมูลชิปเมนต์อย่างละเอียด
       * -------------------------------------------------------------------- */}
      <div className="table-scroll">
        <table className="w-full text-left border-collapse min-w-[980px]">
          <thead>
            <tr className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] font-bold text-slate-700 whitespace-nowrap">
              <th className="py-3.5 pl-4 pr-1 w-10 text-right text-slate-400">#</th>
              <th className="py-3.5 px-4">
                <ColumnFilter
                  label="Job No"
                  active={Boolean(jobNoFilter.trim())}
                  onClear={() => {
                    setJobNoFilter("");
                    setPageNum(1);
                  }}
                >
                  <FilterText
                    value={jobNoFilter}
                    onChange={(v) => {
                      setJobNoFilter(v);
                      setPageNum(1);
                    }}
                    placeholder="เลขงานหรือเลข Join เช่น SHSI2611"
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3">
                <ColumnFilter
                  label="บริการ"
                  active={serviceFilter !== "all"}
                  onClear={() => {
                    setServiceFilter("all");
                    setPageNum(1);
                  }}
                >
                  <FilterOptions
                    single
                    options={serviceOptions}
                    selected={[serviceFilter]}
                    onToggle={(k) => {
                      setServiceFilter(serviceFilter === k ? "all" : k);
                      setPageNum(1);
                    }}
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-4">
                <ColumnFilter
                  label="ผู้นำเข้า / ส่งออก (Importer / Customer)"
                  active={selectedCustomers.length > 0}
                  onClear={() => {
                    setSelectedCustomers([]);
                    setPageNum(1);
                  }}
                >
                  <FilterOptions
                    searchable
                    options={customerOptions.map((c) => ({ key: c.name, label: c.name, count: c.count }))}
                    selected={selectedCustomers}
                    onToggle={toggleCustomer}
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3">
                <ColumnFilter
                  label="สถานะ"
                  active={statusFilter !== "all"}
                  onClear={() => {
                    setStatusFilter("all");
                    setPageNum(1);
                  }}
                >
                  <FilterOptions
                    single
                    options={FWD_STATUS_STEPS.map((s) => ({ key: s.code, label: s.name, count: fwdCounts[s.code] || 0 }))}
                    selected={[statusFilter]}
                    onToggle={(k) => {
                      setStatusFilter(statusFilter === k ? "all" : k);
                      setPageNum(1);
                    }}
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3">B/L No. (MBL / HBL)</th>
              <th className="py-3.5 px-3">Invoice No</th>
              <th className="py-3.5 px-3">
                <div className="flex items-center gap-1">
                  <ColumnFilter
                    label={dateMode === "etd" ? "ETD (Export)" : dateMode === "eta" ? "ETA (Import)" : "ETD / ETA"}
                    active={dateMode !== "all"}
                    onClear={() => {
                      setDateMode("all");
                      setPageNum(1);
                    }}
                  >
                    <FilterOptions
                      single
                      options={[
                        { key: "etd", label: "ETD — งาน Export", count: dateModeCounts.etd },
                        { key: "eta", label: "ETA — งาน Import", count: dateModeCounts.eta },
                      ]}
                      selected={[dateMode]}
                      onToggle={(k) => {
                        setDateMode(dateMode === k ? "all" : (k as "etd" | "eta"));
                        setPageNum(1);
                      }}
                    />
                  </ColumnFilter>
                  <button
                    type="button"
                    onClick={() => {
                      const nextDir = sortCol === "etd" && jobSortDir === "asc" ? "desc" : "asc";
                      setSortCol("etd");
                      setJobSortDir(nextDir);
                      setPageNum(1);
                    }}
                    title="เรียงตามวันกำหนด (Export = ETD, Import = ETA)"
                    aria-label="เรียงตามวันกำหนด ETD/ETA"
                    className={`w-5 h-5 rounded grid place-items-center text-[11px] cursor-pointer ${
                      sortCol === "etd" ? "bg-[#073766] text-white" : "text-slate-400 hover:bg-slate-200"
                    }`}
                  >
                    {sortCol === "etd" ? (jobSortDir === "asc" ? "↑" : "↓") : "↕"}
                  </button>
                </div>
              </th>
              <th className="py-3.5 px-3 whitespace-nowrap">วันที่ปิดงาน</th>
              <th className="py-3.5 px-3">สายเรือ / ตู้ / เส้นทาง</th>
              <th className="py-3.5 px-3">
                <ColumnFilter
                  label="CS"
                  active={selectedCs.length > 0}
                  onClear={() => {
                    setSelectedCs([]);
                    setPageNum(1);
                  }}
                >
                  <FilterOptions
                    searchable
                    options={csOptions}
                    selected={selectedCs}
                    onToggle={toggleCs}
                  />
                </ColumnFilter>
              </th>
              <th className="py-3.5 px-3 min-w-[200px]">Update Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-[13px] tabular-nums">
            {filteredJobs.length === 0 && (
              <tr>
                <td colSpan={12} className="py-12 px-4 text-center text-slate-500">
                  ไม่พบงานที่ตรงกับตัวกรอง
                </td>
              </tr>
            )}
            {filteredJobs
              .slice((pageNum - 1) * pageSize, pageNum * pageSize)
              .map((j, i) => {
                const sm = serviceMeta(j.service);
                const st = statusMeta(j);
                const mainTrader = getJobTraderName(j) || "—";
                const showSubCust =
                  Boolean(normalizeTraderName(j.customer)) &&
                  Boolean(normalizeTraderName(j.consignee)) &&
                  normalizeTraderName(j.customer) !== normalizeTraderName(j.consignee);
                const isHighlighted = highlightedJobNo === j.jobNo;

                return (
                  <tr
                    key={j.id || `${j.service}-${j.jobNo}-${j.sourceRow}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`เปิดรายละเอียดงาน ${j.jobNo}`}
                    onClick={() => onSelectJobNo(j.jobNo, j.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelectJobNo(j.jobNo, j.id);
                      }
                    }}
                    className={`cursor-pointer transition-[background-color] duration-150 focus-visible:outline-none focus-visible:bg-slate-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#073766] ${
                      isHighlighted
                        ? "animate-row-flash"
                        : "hover:bg-slate-50/90"
                    }`}
                  >
                    <td className="py-3 pl-4 pr-1 w-10 text-right text-[12px] text-slate-400 tabular-nums select-none">{(pageNum - 1) * pageSize + i + 1}</td>
                    {/* Job No & Join No */}
                    <td className="py-3 px-4 font-mono font-bold text-[#073766] whitespace-nowrap">
                      <div>{j.jobNo}</div>
                      {j.joinNo && (
                        <div className="text-[10.5px] font-normal text-slate-400 font-mono">
                          Join: {j.joinNo}
                        </div>
                      )}
                    </td>

                    {/* Service Code Badge */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="inline-block font-mono text-[11px] px-2 py-0.5 rounded-md border border-slate-200 bg-slate-100 text-slate-800 font-semibold whitespace-nowrap">
                        {sm.code}
                      </span>
                    </td>

                    {/* Trader / Customer */}
                    <td className="py-3 px-4 max-w-[260px]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCustomer(mainTrader);
                        }}
                        title={`คลิกเพื่อเลือก/ยกเลิกการกรอง: ${mainTrader}`}
                        className={`font-semibold truncate block text-left transition-colors cursor-pointer w-full ${
                          selectedCustomers.includes(mainTrader)
                            ? "text-[#0284c7] underline decoration-[#0284c7] decoration-2"
                            : "text-slate-900 hover:text-[#0284c7] hover:underline"
                        }`}
                      >
                        {mainTrader}
                      </button>
                      {showSubCust && (
                        <div className="text-[11.5px] text-[#6e7e91] truncate">
                          Agent: {j.customer}
                        </div>
                      )}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-0.5 rounded border whitespace-nowrap ${st.badge}`}
                      >
                        <i className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                        {st.label}
                      </span>
                    </td>

                    {/* B/L No (MBL / HBL) */}
                    <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                      {j.mbl || j.hbl || j.bl ? (
                        <div>
                          <div className="font-semibold text-[#102238]">
                            {j.mbl || j.bl || j.hbl}
                          </div>
                          {j.hbl && (j.mbl || j.bl) && j.hbl !== (j.mbl || j.bl) && (
                            <div className="text-[10.5px] text-[#6e7e91] font-mono">
                              HBL: {j.hbl}
                            </div>
                          )}
                          {j.declarationNo && (
                            <div className="text-[10px] text-[#0d7a5f] font-mono">
                              ใบขน: {j.declarationNo}
                            </div>
                          )}
                        </div>
                      ) : j.declarationNo ? (
                        <div className="font-semibold text-[#102238]">
                          {j.declarationNo}
                        </div>
                      ) : (
                        <span className="text-slate-300 font-mono">—</span>
                      )}
                    </td>

                    {/* Invoice No */}
                    <td className="py-3 px-3 font-mono text-xs text-[#102238] max-w-[150px] truncate">
                      {j.invoiceNo || <span className="text-slate-300 font-mono">—</span>}
                    </td>

                    {/* ETD & ETA */}
                    <td className="py-3 px-3 num text-[#102238] whitespace-nowrap">
                      {/* วันกำหนดหลักตัวหนา: Export = ETD, Import = ETA */}
                      {(() => {
                        const exp = isExportJob(j);
                        const main = "font-semibold text-[#102238]";
                        const sub = "text-[11px] text-[#5288b6] font-mono";
                        return (
                          <>
                            <div className={exp ? main : sub}>ETD: {fmtDate(j.etd)}</div>
                            {(j.eta || !exp) && (
                              <div className={exp ? sub : main}>ETA: {fmtDate(j.eta)}</div>
                            )}
                          </>
                        );
                      })()}
                    </td>

                    {/* วันที่ปิดงาน (≈ = ประมาณจากวันเคลียร์ ไม่มี log) */}
                    <td className="py-3 px-3 whitespace-nowrap text-[12.5px]">
                      {(() => {
                        const info = completedMap.get(String(j.id || ""));
                        if (!info) return <span className="text-slate-300">—</span>;
                        return info.estimated ? (
                          <span className="text-slate-400" title="ประมาณจากวันเคลียร์ (ไม่มี log)">≈ {fmtDate(info.date)}</span>
                        ) : (
                          <span className="font-semibold text-emerald-800">{fmtDate(info.date)}</span>
                        );
                      })()}
                    </td>

                    {/* Carrier, Vessel, Container & Route */}
                    <td className="py-2.5 px-3 font-mono text-xs text-[#526275] max-w-[210px]">
                      <div className="font-semibold text-[#102238] truncate">{j.containerType || "—"}</div>
                      {j.carrier && (
                        <div className="text-[11px] font-semibold text-[#073766] truncate mt-0.5 flex items-center gap-1" title={j.carrier}>
                          {j.service?.includes("AIR") ? (
                            <Plane className="w-3 h-3 text-sky-600 shrink-0" />
                          ) : (
                            <Ship className="w-3 h-3 text-slate-500 shrink-0" />
                          )}
                          <span className="truncate">{j.carrier}</span>
                        </div>
                      )}
                      {(j.vessel || j.flightNo) && (
                        <div className="text-[10.5px] text-[#6e7e91] truncate font-normal" title={j.vessel || j.flightNo}>
                          {j.vessel || j.flightNo} {j.flightTime ? `(${j.flightTime})` : ""}
                        </div>
                      )}
                      {(j.pol || j.pod) && (
                        <div className="text-[10px] text-[#8a3800] truncate font-medium mt-0.5" title={`${j.pol || ''} → ${j.pod || ''}`}>
                          {j.pol ? j.pol.split(',')[0].trim() : ''}{j.pol && j.pod ? ' → ' : ''}{j.pod ? j.pod.split(',')[0].trim() : ''}
                        </div>
                      )}
                    </td>

                    {/* CS In-charge */}
                    <td className="py-3 px-3 font-mono text-xs font-semibold text-[#073766] whitespace-nowrap">
                      {(() => {
                        const csVal = normalizeCsName(j.csName);
                        if (!csVal) return <span className="text-slate-300">—</span>;
                        const isCsSelected = selectedCs.includes(csVal);
                        return (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleCs(csVal);
                            }}
                            title={`คลิกเพื่อเลือก/ยกเลิกการกรอง: ${csVal}`}
                            className={`text-left cursor-pointer rounded px-1 -mx-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#073766] ${
                              isCsSelected
                                ? "text-[#0284c7] underline decoration-[#0284c7] decoration-2"
                                : "hover:text-[#0284c7] hover:underline"
                            }`}
                          >
                            {csVal}
                          </button>
                        );
                      })()}
                    </td>

                    {/* Update Status Banner Text (รองรับสีไฮไลต์ด้วย inline style 100%) */}
                    <td className="py-3 px-3 text-[12px] max-w-[240px]">
                      {(() => {
                        const upd = parseUpdateStatus(j.updateStatus);
                        return upd.text ? (
                          <div
                            className="line-clamp-2 font-medium px-2 py-1 rounded border leading-tight text-[11.5px]"
                            style={upd.meta.cellStyle}
                            title={upd.text}
                          >
                            {upd.text}
                          </div>
                        ) : (
                          <span className="text-[#94a3b8]">—</span>
                        );
                      })()}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {/* --------------------------------------------------------------------
       * PAGINATION TOOLBAR: สลับหน้าข้อมูล
       * -------------------------------------------------------------------- */}
      <div className="px-4 py-3 border-t border-[#dce2e8] rounded-b-[12px] flex items-center justify-between text-[13px] text-[#526275]">
        <span>
          หน้า <b className="text-[#102238]">{pageNum}</b> จาก {totalPages}
        </span>
        <div className="flex gap-1.5">
          <button
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="px-3 py-1 rounded border border-[#c5cfd9] disabled:opacity-40 hover:bg-slate-50"
          >
            ก่อนหน้า
          </button>
          <button
            disabled={pageNum >= totalPages}
            onClick={() => setPageNum((p) => p + 1)}
            className="px-3 py-1 rounded border border-[#c5cfd9] disabled:opacity-40 hover:bg-slate-50"
          >
            ถัดไป
          </button>
        </div>
      </div>
    </section>
    </div>
  );
}
