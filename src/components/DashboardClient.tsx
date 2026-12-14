"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — MAIN CLIENT ORCHESTRATOR
 * ============================================================================
 * ไฟล์คอมโพเนนต์หลักที่ทำหน้าที่เป็น Orchestrator ควบคุมหน้าจอทั้งหมดของ Dashboard
 * 
 * สถาปัตยกรรมและการแบ่งโมดูล (Component Architecture):
 * 1. OverviewView: ภาพรวม KPI, สัดส่วนบริการ 5 หมวด, กราฟแนวโน้ม, และคิวงานค้าง
 * 2. JobsTable: ตารางงานทั้งหมด ค้นหา กรองเดือน กรองบริการ กรองสถานะ และ Pagination
 * 3. TransportTable: ตารางเดินรถในประเทศ แยกขนาดตู้ 40' HC/DC, 20' DC, รถบรรทุก
 * 4. SafetyRecoveryView: ระบบความปลอดภัย สำรอง Snapshot กู้คืน และตรวจจับจุดกรอกผิด
 * 5. JobDrawer: หน้าต่างสไลด์ดูรายละเอียด e-Customs 0409 และแก้ไขข้อมูล Web-to-Excel
 * 
 * การเชื่อมต่อข้อมูลแบบ Real-time:
 * - Silent Auto-polling: ดึงข้อมูลสดจาก SharePoint ทุกๆ 15 วินาที ผ่าน `/api/sync`
 * - Two-Way Web-to-Excel Sync: เมื่อแก้ไขใน JobDrawer ข้อมูลจะถูกเขียนลง Excel
 *   บน OneDrive ตรงแถวของงานนั้นผ่าน Microsoft Graph API
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  JobRecord,
  TransportRecord,
  QualityReport,
  AdvanceRecord,
  QualityAlertsReport,
  SnapshotManifestEntry,
} from "@/types/dashboard";
import { fmtNum, fmtDate, withJoinDeadlines, withJoinBookingStatus } from "@/lib/dashboard-helpers";
import { PAGE_KEYS, type PageKey as AppPageKey } from "@/lib/permissions";

const fmtMoney = (n: number | null | undefined) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n || 0));

// นำเข้าคอมโพเนนต์ย่อยที่แยกส่วนไว้ในโฟลเดอร์ src/components/dashboard/
import OverviewView from "./dashboard/OverviewView";
import JobsTable from "./dashboard/JobsTable";
import TransportTable from "./dashboard/TransportTable";
import SafetyRecoveryView from "./dashboard/SafetyRecoveryView";
import JobDrawer from "./dashboard/JobDrawer";
import { StagingUploadView } from "./dashboard/StagingUploadView";
import FreightView from "./dashboard/FreightView";
import CompanyJobsView from "./dashboard/CompanyJobsView";
import SoaView from "./dashboard/SoaView";
import ActivityLogView from "./dashboard/ActivityLogView";
import type { SoaSnapshot } from "@/lib/soa-parser";
import AdvanceImport from "./dashboard/AdvanceImport";
import ColumnFilter, {
  countOptions,
  FilterDateRange,
  FilterOptions,
  FilterText,
  inRange,
  NO_RANGE,
} from "./dashboard/ColumnFilter";
import { withAdvanceState } from "@/lib/advance-parser";
import { freightToJobRecord, mergeFreightIntoJobs, withoutFreightJobs, type FreightDataset } from "@/lib/freight-parser";

import {
  LayoutDashboard,
  Briefcase,
  Truck,
  Wallet,
  UploadCloud,
  Globe2,
  Building2,
  ReceiptText,
  ShieldCheck,
  Menu,
  Search,
  RefreshCw,
  FileSpreadsheet,
  LogOut,
  History,
  X,
} from "lucide-react";

/** ตัวกรองบนหัวคอลัมน์ของหน้าเงินทดรองจ่าย */
const NO_ADV_FILTER = {
  advNo: "",
  jobNo: "",
  payTo: [] as string[],
  customer: [] as string[],
  advDate: NO_RANGE,
  clearDate: NO_RANGE,
};

/* ============================================================================
 * 1. TYPES & PAGE METADATA CONFIGURATION
 * ============================================================================ */
type PageKey = AppPageKey;

const PAGE_META: Record<PageKey, { title: string; sub: string }> = {
  overview: {
    title: "ภาพรวมงานปฏิบัติการ",
    sub: "ศูนย์ควบคุมชิปเมนต์ การเดินเรือ เที่ยวบิน และงานรถขนส่งในประเทศ",
  },
  jobs: {
    title: "ทะเบียนงานชิปเมนต์",
    sub: "สถานะงานนำเข้า-ส่งออกทางเรือ ทางอากาศ และเฟรต ประจำปี 2026",
  },
  transport: {
    title: "ตารางเดินรถในประเทศ",
    sub: "สถานะตู้คอนเทนเนอร์ 20'/40' และรถบรรทุกขนส่งสินค้า",
  },
  advances: {
    title: "บันทึกเงินทดรองจ่าย",
    sub: "ติดตามค่าใช้จ่ายหน้างาน ค่าธรรมเนียมท่าเรือ และรอบเคลียร์บัญชี",
  },
  freight: {
    title: "AIR/OCEAN FREIGHT",
    sub: "งานขนส่งระหว่างประเทศ SI Ocean Import · SE Ocean Export · AI Air Import · AE Air Export",
  },
  companies: {
    title: "จำนวนงานรายบริษัท",
    sub: "Top 10 บริษัท และปริมาณงานรายเดือน",
  },
  soa: {
    title: "Statement of Account",
    sub: "Overseas Agents — AR & AP",
  },
  upload: {
    title: "นำเข้าและประมวลผลไฟล์",
    sub: "ระบบผสานข้อมูลอัจฉริยะจากรายงาน FWD System เข้าสู่ฐานข้อมูลหลัก",
  },
  safety: {
    title: "ระบบสำรองและกู้คืนข้อมูล",
    sub: "ประวัติการซิงก์ จุดสำรองข้อมูล และการจัดการกู้คืนข้อมูล",
  },
  activity: {
    title: "ประวัติการใช้งาน",
    sub: "ใคร Login/Logout และแก้ไขข้อมูลอะไร เมื่อไหร่",
  },
};

interface DashboardClientProps {
  /** มีค่าเมื่อเปิดหน้า SOA ตรง ๆ */
  initialSoa?: SoaSnapshot | null;
  /** รายการงานทั้งหมดเริ่มต้นที่โหลดจาก Server Components */
  initialJobs: JobRecord[];
  /** รายการเที่ยวรถเริ่มต้น */
  initialTransport: TransportRecord[];
  /** สรุปรายงานคุณภาพข้อมูล */
  quality: QualityReport;
  /** รายการเงินทดรองจ่ายเริ่มต้น */
  initialAdvances: AdvanceRecord[];
  /** รายงานข้อผิดพลาดที่ตรวจจับได้ */
  initialQualityAlerts?: QualityAlertsReport;
  /** ประวัติ Snapshot สำหรับกู้คืน */
  initialSnapshots?: SnapshotManifestEntry[];
  /** งาน AIR/OCEAN FREIGHT (SI/SE/AI/AE) */
  initialFreight?: FreightDataset;
  /** หน้าที่ต้องการให้แสดงเป็นหน้าแรก */
  initialPage?: PageKey;
  /** รหัส Job No ที่ต้องการเปิด Drawer ทันที (ถ้ามี) */
  initialJobNo?: string;
  /** เปิดโหมดแก้ไขทันทีหรือไม่ */
  initialEdit?: boolean;
  /** ดึงข้อมูลจากฐานข้อมูลไม่ได้ กำลังแสดงข้อมูลสำรอง */
  dbUnavailable?: boolean;
  /** User ID ที่ login อยู่ */
  currentUser?: string;
  /** หน้าที่ผู้ใช้นี้มีสิทธิ์เข้า (เมนูอื่นจะถูกซ่อน) */
  allowedPages?: readonly PageKey[];
}

export default function DashboardClient({
  initialJobs,
  initialTransport,
  initialSoa,
  quality,
  initialAdvances,
  initialQualityAlerts,
  initialSnapshots,
  initialFreight,
  initialPage = "overview",
  initialJobNo,
  initialEdit = false,
  dbUnavailable = false,
  currentUser = "",
  allowedPages = PAGE_KEYS,
}: DashboardClientProps) {
  const canSee = (p: PageKey) => allowedPages.includes(p);
  // มีสิทธิ์ครบทุกหน้า = ส่งออก Excel ทั้งระบบได้ (ไฟล์รวมข้อมูลทุกหน้า)
  const fullAccess = PAGE_KEYS.every((p) => allowedPages.includes(p));
  /* ==========================================================================
   * 2. STATE MANAGEMENT (DATA STORES)
   * ========================================================================== */
  // หน้าปัจจุบันที่กำลังเปิด
  const [page, setPageRaw] = useState<PageKey>(initialPage);
  // ไม่ให้เปลี่ยนไปหน้าที่ไม่มีสิทธิ์ (ทางลัดจากหน้าอื่น ๆ)
  const setPage = (p: PageKey) => {
    if (allowedPages.includes(p)) setPageRaw(p);
  };

  // ข้อมูลงาน ชิปเมนต์ เที่ยวรถ และเงินทดรองจ่าย
  const [jobs, setJobs] = useState<JobRecord[]>(initialJobs);
  const [transport, setTransport] = useState<TransportRecord[]>(initialTransport);
  const [advances, setAdvances] = useState<AdvanceRecord[]>(initialAdvances);
  const [freight, setFreight] = useState<FreightDataset>(
    initialFreight ?? { records: [], generatedAt: "", sources: [] }
  );

  // ข้อมูลด้านความปลอดภัย และข้อผิดพลาดที่ระบบตรวจจับได้
  const [qualityAlerts, setQualityAlerts] = useState<QualityAlertsReport>(
    initialQualityAlerts || {
      summary: {
        dateSwapsCount: 0,
        crossSheetDupsCount: 0,
        unlinkedTransportCount: 0,
        hiddenSheetsCount: 0,
        totalAlerts: 0,
      },
      dateSwaps: [],
      crossSheetDuplicates: [],
      unlinkedTransport: [],
      hiddenSheets: [],
    }
  );
  const [snapshots, setSnapshots] = useState<SnapshotManifestEntry[]>(
    initialSnapshots || []
  );

  /* ==========================================================================
   * 3. STATE MANAGEMENT (UI CONTROLS & FILTERS)
   * ========================================================================== */
  // ควบคุมเมนู Sidebar บนมือถือ
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // ตัวกรองเดือนส่วนกลาง (แชร์ระหว่าง Overview และ Jobs Table)
  const [monthFilter, setMonthFilter] = useState<string>("all");

  // ตัวเลือกส่งต่อการกรองเฉพาะงานเกินกำหนดจากหน้า Overview ไปยัง Jobs Table
  const [jobsOverdueOnly, setJobsOverdueOnly] = useState<boolean>(false);
  // วันที่ปิดงาน (YYYY-MM-DD) ที่เลือกจากการ์ด "ปิดงานวันนี้" ในหน้าภาพรวม → กรองตารางทะเบียนชิปเมนต์
  const [jobsCompletedDay, setJobsCompletedDay] = useState<string | null>(null);

  // รหัสงานที่เปิดใน Drawer (null หากปิด Drawer)
  const [selectedJobNo, setSelectedJobNo] = useState<string | null>(
    initialJobNo || null
  );

  // id ของแถวที่เลือก (เลขงานซ้ำได้ จึงใช้ jobNo อย่างเดียวไม่พอ)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  // ใช้ initialEdit เฉพาะการเปิดครั้งแรกจาก deep-link (?edit=1) แล้วรีเซ็ตทันทีเมื่อเปิดงานอื่นหรือปิด Drawer
  const [drawerInitialEdit, setDrawerInitialEdit] = useState<boolean>(Boolean(initialEdit));

  const openJob = (jobNo: string, id?: string) => {
    setDrawerInitialEdit(false);
    setSelectedJobNo(jobNo);
    setSelectedJobId(id ?? null);
  };

  // รหัสงานที่เพิ่งได้รับการอัปเดต (สำหรับแสดงแถบสีไฮไลต์ Flash Animation)
  const [highlightedJobNo, setHighlightedJobNo] = useState<string | null>(null);

  // Toast แจ้งเตือนความสำเร็จ/ข้อผิดพลาด
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // สถานะการซิงก์ข้อมูลแบบเรียลไทม์
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isStale, setIsStale] = useState<boolean>(dbUnavailable);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ตัวกรองของหน้าเงินทดรองจ่าย (Advances)
  const [advQ, setAdvQ] = useState("");
  // คำค้นเริ่มต้นของแท็บ Freight เมื่อเปิดงานมาจากหน้ารายบริษัท
  const [freightQuery, setFreightQuery] = useState("");
  const [advState, setAdvState] = useState("all");
  const [advPage, setAdvPage] = useState(1);
  const [advFilter, setAdvFilter] = useState(NO_ADV_FILTER);
  const [advSortDir, setAdvSortDir] = useState<"asc" | "desc">("desc");
  const [advSortCol, setAdvSortCol] = useState<"advNo" | "status" | "amount">("advNo");
  const advPageSize = 50;

  // ค้นหา Job Record ที่กำลังเลือกเปิดดูใน Drawer + ดัชนี O(1) สำหรับหน้า Advances
  // หน้าภาพรวม: หมวด Freight ใช้งาน AIR/OCEAN จากแท็บ AIR/OCEAN FREIGHT (ไม่นับเลขงานซ้ำ)
  // งาน SH… ที่ Join กับงานที่ยังเป็น Job Booking Request (รายงาน Booking ของชิปปิ้ง) → แสดงเป็น Booking Request
  const statusJobs = useMemo(
    () => withJoinBookingStatus(jobs, jobs, freight.records.map(freightToJobRecord)),
    [jobs, freight]
  );
  const overviewJobs = useMemo(() => mergeFreightIntoJobs(statusJobs, freight.records), [statusJobs, freight]);
  // ทะเบียนชิปเมนต์: ไม่แสดงงาน Freight (SI/SE/AI/AE) — ดูได้ในแท็บ AIR/OCEAN FREIGHT
  // แต่ยังยืม ETA/ETD จากงาน Join (รวม Freight) เหมือนหน้าภาพรวม เพื่อให้นับงานเลยกำหนดตรงกัน
  const shipmentJobs = useMemo(
    () => withJoinDeadlines(withoutFreightJobs(statusJobs), overviewJobs),
    [statusJobs, overviewJobs]
  );

  const sameNoJobs = useMemo(
    () => (selectedJobNo ? jobs.filter((j) => j.jobNo === selectedJobNo) : []),
    [jobs, selectedJobNo]
  );
  const selectedJob =
    sameNoJobs.find((j) => selectedJobId && j.id === selectedJobId) || sameNoJobs[0] || null;

  const jobNoSet = useMemo(() => new Set(jobs.map((j) => j.jobNo).filter(Boolean)), [jobs]);

  // เคลียร์แล้ว = มี Clear No เท่านั้น (งานปิดแล้วแต่เงินยังไม่เคลียร์ ต้องยังเห็นอยู่)
  const advanceRows = useMemo(() => advances.map((r) => withAdvanceState(r)), [advances]);

  const advSummary = useMemo(() => {
    const sum = { all: advanceRows.length, uncleared: 0, overdue: 0, cleared: 0 };
    for (const r of advanceRows) {
      if (r.state === "cleared") sum.cleared += 1;
      else sum.uncleared += 1;
      if (r.state === "overdue") sum.overdue += 1;
    }
    return sum;
  }, [advanceRows]);

  // ยอดเงิน (บาท) ของแต่ละการ์ดสรุป
  const advAmount = useMemo(() => {
    const amt = { uncleared: 0, overdue: 0, cleared: 0 };
    for (const r of advanceRows) {
      const v = r.amount || 0;
      if (r.state === "cleared") amt.cleared += v;
      else amt.uncleared += v;
      if (r.state === "overdue") amt.overdue += v;
    }
    return amt;
  }, [advanceRows]);

  // ยอดที่ยังไม่เคลียร์จริง = Advance − Clear (คอลัมน์ DIFF ในรายงาน) ของรายการที่ยังไม่มี Clear No
  const advOutstanding = useMemo(() => {
    const out = { total: 0, pending: 0, overdue: 0 };
    for (const r of advanceRows) {
      if (r.state === "cleared") continue;
      const v = Math.max(0, (r.amount || 0) - (r.cleared || 0));
      out.total += v;
      out[r.state] += v;
    }
    return out;
  }, [advanceRows]);

  const { advPayToOptions, advCustomerOptions } = useMemo(
    () => ({
      advPayToOptions: countOptions(advanceRows.map((r) => r.payTo)),
      advCustomerOptions: countOptions(advanceRows.map((r) => r.customer)),
    }),
    [advanceRows]
  );
  const updateAdvFilter = (patch: Partial<typeof NO_ADV_FILTER>) => {
    setAdvFilter((p) => ({ ...p, ...patch }));
    setAdvPage(1);
  };
  const advColumnFiltered = JSON.stringify(advFilter) !== JSON.stringify(NO_ADV_FILTER);
  const hasAdvFilters = Boolean(advQ.trim()) || advState !== "all" || advColumnFiltered;

  const filteredAdvances = useMemo(() => {
    const advKey = advFilter.advNo.replace(/\s+/g, "").toUpperCase();
    const jobKey = advFilter.jobNo.replace(/\s+/g, "").toUpperCase();
    const trimmed = advQ.trim().toLowerCase();
    const compactLow = trimmed.replace(/\s+/g, "");
    return advanceRows
      .filter((r) => {
        if (advState === "uncleared" ? r.state === "cleared" : advState !== "all" && r.state !== advState) return false;
        if (advKey && !r.advNo.toUpperCase().includes(advKey)) return false;
        if (jobKey && ![r.jobNo, r.joinNo].some((v) => String(v || "").toUpperCase().includes(jobKey))) return false;
        if (advFilter.payTo.length > 0 && !advFilter.payTo.includes(r.payTo)) return false;
        if (advFilter.customer.length > 0 && !advFilter.customer.includes(r.customer)) return false;
        if (!inRange(r.advDate, advFilter.advDate) || !inRange(r.clearDate, advFilter.clearDate)) return false;
        if (trimmed) {
          return [
            r.advNo, r.jobNo, r.joinNo, r.obl, r.hbl,
            r.customer, r.payTo, r.clearNo, r.recPayDocNo, r.batchAdvNo, r.shipping,
          ].some((v) => {
            const str = String(v || "").toLowerCase();
            return str.includes(trimmed) || (compactLow.length >= 4 && str.replace(/\s+/g, "").includes(compactLow));
          });
        }
        return true;
      })
      .sort((a, b) => {
        const dir = advSortDir === "desc" ? -1 : 1;
        if (advSortCol === "status") {
          // เคลียร์แล้วถือว่าค้าง -1 วัน → อยู่ท้ายสุดเมื่อเรียงมากไปน้อย; วันเท่ากันเรียง Adv. No ใหม่สุดก่อน
          const ka = a.state === "cleared" ? -1 : a.ageDays;
          const kb = b.state === "cleared" ? -1 : b.ageDays;
          if (ka !== kb) return (ka - kb) * dir;
          return b.advNo.localeCompare(a.advNo);
        }
        if (advSortCol === "amount" && a.amount !== b.amount) return (a.amount - b.amount) * dir;
        return a.advNo.localeCompare(b.advNo) * dir;
      });
  }, [advanceRows, advState, advQ, advSortCol, advSortDir, advFilter]);
  const filteredAdvTotal = useMemo(
    () => filteredAdvances.reduce((s, r) => s + (r.amount || 0), 0),
    [filteredAdvances]
  );

  // แท็บเบราว์เซอร์แสดงหัวข้อของหน้าที่เปิดอยู่
  useEffect(() => {
    document.title = `${PAGE_META[page].title} | Perkin Logistics`;
  }, [page]);

  /* ==========================================================================
   * 4. KEYBOARD SHORTCUTS
   * คีย์ลัด Escape สำหรับปิด Drawer หรือเมนูมือถือ
   * ========================================================================== */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedJobNo) {
          setSelectedJobNo(null);
        } else {
          setSidebarOpen(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedJobNo]);

  /**
   * ฟังก์ชันแสดง Toast ข้อความแจ้งเตือนที่มุมขวาล่าง 4 วินาที
   */
  function showToast(msg: string) {
    setToastMsg(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(null), 4000);
  }

  /* ==========================================================================
   * 5. REAL-TIME DATA SYNCHRONIZATION
   * ซิงก์ข้อมูลสดจาก SharePoint Excel ผ่าน API Route
   * ========================================================================== */
  const handleSyncNow = async (silent = false) => {
    setIsSyncing(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`Sync failed (${res.status})`);
      {
        const data = await res.json();
        if (Array.isArray(data.jobs)) setJobs(data.jobs);
        if (Array.isArray(data.transport)) setTransport(data.transport);
        if (Array.isArray(data.advances)) setAdvances(data.advances);
        if (data.qualityAlerts) setQualityAlerts(data.qualityAlerts);
        if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
        setIsStale(false);
        if (!silent) {
          showToast(
            `ซิงก์ข้อมูลสดจาก SharePoint สำเร็จ (${
              data.totalJobs ?? data.jobs?.length ?? 0
            } งาน)`
          );
        }
      }
    } catch {
      if (!silent) {
        showToast("ซิงก์ข้อมูลไม่สำเร็จ ข้อมูลบนหน้าจออาจไม่ใช่ข้อมูลล่าสุด");
      }
    } finally {
      setIsSyncing(false);
    }
  };

  /**
   * เมื่อแก้ไขข้อมูลใน Drawer สำเร็จ ให้อัปเดตข้อมูลใน State ของระบบทันที
   * พร้อมเปิด Flash Highlight ให้แถวงานในตาราง
   */
  const handleJobUpdated = (updatedJob: JobRecord) => {
    setJobs((prev) =>
      prev.map((j) =>
        (updatedJob.id ? j.id === updatedJob.id : j.jobNo === updatedJob.jobNo) ? updatedJob : j
      )
    );
    setHighlightedJobNo(updatedJob.jobNo);
    setTimeout(() => {
      setHighlightedJobNo((curr) => (curr === updatedJob.jobNo ? null : curr));
    }, 2500);
  };

  /* ==========================================================================
   * 7. RENDER MAIN SHELL & ROUTER
   * ========================================================================== */
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] bg-[#f5f6f8] text-[#102238]">
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="ปิดเมนู"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-[#071a2f]/40 lg:hidden cursor-pointer"
        />
      )}

      {/* --------------------------------------------------------------------
       * SIDEBAR NAVIGATION (Perkin Navy Theme #071a2f)
       * -------------------------------------------------------------------- */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[260px] bg-[#071a2f] text-white flex flex-col justify-between border-r border-white/10 transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="p-5">
          {/* โลโก้บริษัท */}
          <div className="pb-5 border-b border-white/10">
            <div className="flex items-center justify-between gap-2">
              <div className="bg-white rounded-[7px] px-3 py-1.5 shadow-sm inline-flex items-center">
                <img
                  src="/assets/perkin-logo.png"
                  alt="Perkin Logistics"
                  height={28}
                  style={{ height: "28px", maxHeight: "28px", width: "auto", objectFit: "contain" }}
                  className="h-7 w-auto object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="ปิดเมนู"
                className="lg:hidden p-1.5 rounded-lg border border-white/15 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11.5px] font-medium text-[#bed0df] truncate mt-2.5">
              PERKIN LOGISTICS (THAILAND) CO.,LTD.
            </p>
          </div>

          {/* รายการเมนูหลัก 6 ส่วน */}
          <div className="mt-6 mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            ระบบปฏิบัติการ
          </div>
          <nav className="space-y-1" aria-label="เมนูหลัก">
            {[
              { id: "overview", label: "ภาพรวมงาน", icon: LayoutDashboard },
              { id: "jobs", label: "ทะเบียนชิปเมนต์", icon: Briefcase },
              { id: "transport", label: "ตารางเดินรถ", icon: Truck },
              { id: "advances", label: "เงินทดรองจ่าย", icon: Wallet },
              { id: "freight", label: "AIR/OCEAN FREIGHT", icon: Globe2 },
              { id: "companies", label: "งานรายบริษัท", icon: Building2 },
              { id: "soa", label: "SOA", icon: ReceiptText },
              { id: "upload", label: "นำเข้าไฟล์ FWD", icon: UploadCloud },
              {
                id: "safety",
                label: "สำรองและกู้คืน",
                icon: ShieldCheck,
              },
              { id: "activity", label: "ประวัติการใช้งาน", icon: History },
            ]
              .filter((item) => canSee(item.id as PageKey))
              .map((item) => {
              const Icon = item.icon;
              const active = page === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setPage(item.id as PageKey);
                    setJobsCompletedDay(null);
                    setFreightQuery("");
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-[background-color,color] duration-150 cursor-pointer ${
                    active
                      ? "bg-[#0c2340] text-white shadow-xs border border-white/10"
                      : "text-slate-300 hover:bg-white/5 hover:text-white"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? "text-[#f56a22]" : "text-slate-400"}`} />
                  <span className="truncate">{item.label}</span>
                  {active && (
                    <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#f56a22]" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* ผู้ใช้ที่ login อยู่ + ออกจากระบบ */}
        <div className="p-4 border-t border-white/10 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-[#0c2340] border border-white/10 flex items-center justify-center text-xs font-bold text-[#f56a22] shrink-0">
            {currentUser.slice(0, 1).toUpperCase() || "?"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-400">เข้าสู่ระบบเป็น</div>
            <div className="text-sm font-semibold truncate">{currentUser || "—"}</div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
              window.location.replace("/login");
            }}
            title="ออกจากระบบ"
            aria-label="ออกจากระบบ"
            className="h-8 px-2.5 rounded-lg border border-white/10 text-slate-300 hover:bg-white/5 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" /> ออก
          </button>
        </div>
      </aside>

      {/* --------------------------------------------------------------------
       * MAIN CONTENT AREA: HEADER + VIEWS
       * -------------------------------------------------------------------- */}
      <div className="min-w-0 flex flex-col">
        {/* Sticky Topbar */}
        <header className="sticky top-0 z-30 h-[72px] bg-white border-b border-slate-200/90 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-800 hover:bg-slate-50 transition-colors"
              aria-label="เปิดเมนู"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg lg:text-xl font-bold text-[#0c2340] tracking-tight truncate">
                {PAGE_META[page].title}
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 truncate mt-0.5">
                {PAGE_META[page].sub}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* ปุ่มกดรีเฟรชข้อมูล */}
            <button
              type="button"
              onClick={() => handleSyncNow(false)}
              disabled={isSyncing}
              aria-label="รีเฟรชข้อมูลจากไฟล์ระบบ"
              className="h-9 px-3.5 rounded-lg bg-[#f56a22] hover:bg-[#e05612] disabled:opacity-60 text-white font-semibold text-xs flex items-center gap-2 shadow-xs transition-[background-color] duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#f56a22] btn-press"
              title="ประมวลผลข้อมูลล่าสุดจากไฟล์ในเครื่อง"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? "animate-spin" : ""}`}
              />
              <span>{isSyncing ? "กำลังซิงก์..." : "รีเฟรชข้อมูล"}</span>
            </button>

            {/* ส่งออกข้อมูลปัจจุบันของเว็บ (ไม่ใช่ไฟล์ Booking Report) */}
            {fullAccess && (
            <a
              href="/api/export"
              download
              aria-label="ดาวน์โหลดข้อมูลปัจจุบันของเว็บเป็นไฟล์ Excel"
              className="hidden sm:flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-[background-color,border-color] duration-150 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#0d7a5f] btn-press shadow-2xs"
              title="ข้อมูลปัจจุบันของเว็บ — ไม่ใช่ไฟล์ 2026 Booking Report ห้ามนำไปทับบน SharePoint"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#0d7a5f]" />
              <span>ส่งออก Excel</span>
            </a>
            )}

            {/* ทางลัดไปหน้าอัปโหลดไฟล์ FWD */}
            {canSee("upload") && (
            <button
              type="button"
              onClick={() => setPage("upload")}
              aria-label="เปิดหน้าต่างอัปโหลดไฟล์ FWD และใบขน"
              className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-[background-color,border-color,color] duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#0c2948] btn-press ${
                page === "upload"
                  ? "bg-[#0c2948] border-[#0c2948] text-white shadow-xs"
                  : "bg-white border-slate-200 hover:bg-slate-50 text-slate-700 shadow-2xs"
              }`}
              title="โยนไฟล์รายงาน FWD เพื่ออัปเดตอัตโนมัติ"
            >
              <UploadCloud className="w-4 h-4 text-[#f56a22]" />
              <span>อัปโหลด FWD</span>
            </button>
            )}
          </div>
        </header>

        {/* ------------------------------------------------------------------
         * PAGE BODY: RENDER DYNAMIC VIEW ACCORDING TO ACTIVE PAGE
         * ------------------------------------------------------------------ */}
        <main className="p-4 lg:p-8 max-w-[1600px] w-full mx-auto">
          {isStale && (
            <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
              เชื่อมต่อฐานข้อมูลไม่ได้ ข้อมูลที่แสดงเป็นข้อมูลสำรองซึ่งอาจเก่า กรุณางดแก้ไขหรืออัปโหลด แล้วกด “รีเฟรชข้อมูล” อีกครั้ง
            </div>
          )}
          <div key={page} className="animate-view-in space-y-6">
            {/* VIEW 1: EXECUTIVE OVERVIEW */}
            {page === "overview" && (
              <OverviewView
                jobs={overviewJobs}
                transport={transport}
                monthFilter={monthFilter}
                setMonthFilter={setMonthFilter}
                onSelectJobNo={openJob}
                onNavigateJobs={(overdueOnly) => {
                  setJobsOverdueOnly(Boolean(overdueOnly));
                  setJobsCompletedDay(null);
                  setPage("jobs");
                }}
                onNavigateCompletedDay={(day) => {
                  setJobsOverdueOnly(false);
                  setJobsCompletedDay(day);
                  setPage("jobs");
                }}
              />
            )}

            {/* VIEW 2: ALL SHIPMENTS TABLE */}
            {page === "jobs" && (
              <JobsTable
                jobs={shipmentJobs}
                monthFilter={monthFilter}
                setMonthFilter={setMonthFilter}
                onSelectJobNo={openJob}
                initialOverdueOnly={jobsOverdueOnly}
                initialCompletedDay={jobsCompletedDay}
                highlightedJobNo={highlightedJobNo}
              />
            )}

          {/* VIEW 3: INLAND TRANSPORT FLEET */}
          {page === "transport" && (
            <TransportTable
              transport={transport}
              onSelectJobNo={(jobNo) => openJob(jobNo)}
            />
          )}

          {/* VIEW 4: SHIPPING ADVANCES & CLEARING */}
          {page === "advances" && (() => {
            const advTotalPages = Math.max(1, Math.ceil(filteredAdvances.length / advPageSize));
            const safeAdvPage = Math.min(advPage, advTotalPages);
            const pagedAdv = filteredAdvances.slice((safeAdvPage - 1) * advPageSize, safeAdvPage * advPageSize);

            return (
              <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* ยอดเงิน Advance ที่ยังค้าง (ยังไม่มี Clear No) */}
                <div className="bg-[#c9252d] text-white rounded-[12px] border border-[#a51d24] ring-2 ring-[#c9252d]/25 px-4 py-3.5 shadow-xs">
                  <span className="block text-[12px] font-semibold text-white/90">
                    ยอดที่ยังไม่เคลียร์ ({fmtNum(advSummary.uncleared)} รายการ)
                  </span>
                  <span className="block mt-1 text-[24px] font-extrabold tabular-nums">
                    {fmtMoney(advOutstanding.total)} <span className="text-[13px] font-medium">บาท</span>
                  </span>
                  <span className="block mt-0.5 text-[12px] text-white/90 tabular-nums">
                    ไม่เกิน 5 วัน {fmtMoney(advOutstanding.pending)} · เกิน 5 วัน {fmtMoney(advOutstanding.overdue)}
                  </span>
                </div>
                {(
                  [
                    ["uncleared", "ยังไม่เคลียร์", "text-[#b45309]"],
                    ["cleared", "เคลียร์แล้ว", "text-[#0d7a5f]"],
                  ] as const
                ).map(([k, label, color]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={advState === k}
                    onClick={() => {
                      setAdvState(k);
                      setAdvPage(1);
                    }}
                    className={`text-left bg-white rounded-[12px] border px-4 py-3.5 shadow-xs cursor-pointer hover:border-[#073766] ${
                      advState === k ? "border-[#073766] ring-1 ring-[#073766]" : "border-[#dce2e8]"
                    }`}
                  >
                    <span className="block text-[12px] font-semibold text-[#526275]">{label}</span>
                    <span className={`block mt-1 text-[22px] font-bold tabular-nums ${color}`}>
                      {fmtNum(advSummary[k])} <span className="text-[13px] font-medium">รายการ</span>
                    </span>
                    <span className="block mt-0.5 text-[13px] font-semibold tabular-nums text-[#102238]">
                      {fmtMoney(advAmount[k])} <span className="font-medium text-[#526275]">บาท</span>
                    </span>
                  </button>
                ))}
              </div>
              <section className="bg-white rounded-[12px] border border-[#dce2e8] shadow-xs overflow-hidden">
                <div className="p-4 border-b border-[#dce2e8] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative w-full sm:w-[290px]">
                      <Search className="w-4 h-4 text-[#6e7e91] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        aria-label="ค้นหาตาม Adv No, Job No, ลูกค้า, ผู้รับเงิน หรือ Clear No"
                        value={advQ}
                        onChange={(e) => {
                          setAdvQ(e.target.value);
                          setAdvPage(1);
                        }}
                        placeholder="ค้นหา AV No, Job No, ลูกค้า, ผู้รับเงิน, CL No…"
                        className="w-full h-9 pl-9 pr-3 rounded-[6px] border border-[#c5cfd9] text-[13px] outline-none focus:border-[#f56a22]"
                      />
                    </div>
                    <div className="inline-flex rounded-[6px] border border-[#c5cfd9] overflow-hidden text-[12.5px] font-medium">
                      {(
                        [
                          ["all", "ทั้งหมด"],
                          ["uncleared", "ยังไม่เคลียร์"],
                          ["overdue", "เกิน 5 วัน"],
                          ["cleared", "เคลียร์แล้ว"],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          onClick={() => {
                            setAdvState(k);
                            setAdvPage(1);
                          }}
                          className={`px-3 h-9 border-l first:border-l-0 border-[#dce2e8] cursor-pointer ${
                            advState === k
                              ? "bg-[#071a2f] text-white"
                              : "bg-white text-[#526275] hover:bg-slate-50"
                          }`}
                        >
                          {label} <span className="tabular-nums opacity-70">{fmtNum(advSummary[k])}</span>
                        </button>
                      ))}
                    </div>
                    <span className="text-xs font-medium text-slate-500">
                      พบ <strong className="text-slate-900 font-bold tabular-nums">{fmtNum(filteredAdvances.length)}</strong> รายการ
                      {" · "}รวม{" "}
                      <strong className="text-slate-900 font-bold tabular-nums">{fmtMoney(filteredAdvTotal)}</strong> บาท
                    </span>
                    {hasAdvFilters && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdvQ("");
                          setAdvState("all");
                          setAdvFilter(NO_ADV_FILTER);
                          setAdvPage(1);
                        }}
                        className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                      >
                        ล้างตัวกรอง
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      เรียงตาม:
                      <select
                        value={`${advSortCol}_${advSortDir}`}
                        onChange={(e) => {
                          const [col, dir] = e.target.value.split("_") as ["advNo" | "status" | "amount", "asc" | "desc"];
                          setAdvSortCol(col);
                          setAdvSortDir(dir);
                          setAdvPage(1);
                        }}
                        className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer"
                      >
                        <option value="advNo_desc">ใหม่สุดก่อน (Adv. No)</option>
                        <option value="advNo_asc">เก่าสุดก่อน (Adv. No)</option>
                        <option value="status_desc">สถานะ: ค้างนานสุดก่อน (มาก→น้อย)</option>
                        <option value="status_asc">สถานะ: ค้างน้อยสุดก่อน (น้อย→มาก)</option>
                        <option value="amount_desc">ยอด Advance: มาก→น้อย</option>
                        <option value="amount_asc">ยอด Advance: น้อย→มาก</option>
                      </select>
                    </label>
                  </div>

                  <AdvanceImport onImported={setAdvances} showToast={showToast} />
                </div>

                <div className="table-scroll">
                  <table className="w-full text-left border-collapse min-w-[1280px]">
                    <thead>
                      <tr className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] font-bold text-slate-700 whitespace-nowrap">
                        <th className="py-3.5 pl-4 pr-1 w-10 text-right text-slate-400">#</th>
                        <th className="py-3.5 px-4">
                          <ColumnFilter
                            label="Adv. No"
                            active={Boolean(advFilter.advNo.trim())}
                            onClear={() => updateAdvFilter({ advNo: "" })}
                          >
                            <FilterText
                              value={advFilter.advNo}
                              onChange={(v) => updateAdvFilter({ advNo: v })}
                              placeholder="เลข AV เช่น AV2611"
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-3">
                          <ColumnFilter
                            label="Job No"
                            active={Boolean(advFilter.jobNo.trim())}
                            onClear={() => updateAdvFilter({ jobNo: "" })}
                          >
                            <FilterText
                              value={advFilter.jobNo}
                              onChange={(v) => updateAdvFilter({ jobNo: v })}
                              placeholder="เลขงานหรือเลข Join"
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-4">
                          <ColumnFilter
                            label="ผู้รับเงิน / Shipping (Pay To)"
                            active={advFilter.payTo.length > 0}
                            onClear={() => updateAdvFilter({ payTo: [] })}
                          >
                            <FilterOptions
                              searchable
                              options={advPayToOptions}
                              selected={advFilter.payTo}
                              onToggle={(k) =>
                                updateAdvFilter({
                                  payTo: advFilter.payTo.includes(k)
                                    ? advFilter.payTo.filter((x) => x !== k)
                                    : [...advFilter.payTo, k],
                                })
                              }
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-4">
                          <ColumnFilter
                            label="ลูกค้า (Customer)"
                            active={advFilter.customer.length > 0}
                            onClear={() => updateAdvFilter({ customer: [] })}
                          >
                            <FilterOptions
                              searchable
                              options={advCustomerOptions}
                              selected={advFilter.customer}
                              onToggle={(k) =>
                                updateAdvFilter({
                                  customer: advFilter.customer.includes(k)
                                    ? advFilter.customer.filter((x) => x !== k)
                                    : [...advFilter.customer, k],
                                })
                              }
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-3">
                          <ColumnFilter
                            label="วันที่เบิก"
                            active={Boolean(advFilter.advDate.from || advFilter.advDate.to)}
                            onClear={() => updateAdvFilter({ advDate: NO_RANGE })}
                          >
                            <FilterDateRange
                              from={advFilter.advDate.from}
                              to={advFilter.advDate.to}
                              onChange={(from, to) => updateAdvFilter({ advDate: { from, to } })}
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-3 text-right">ยอด Advance (บาท)</th>
                        <th className="py-3.5 px-3">
                          <ColumnFilter
                            label="วันที่เคลียร์ / Clear No"
                            active={Boolean(advFilter.clearDate.from || advFilter.clearDate.to)}
                            onClear={() => updateAdvFilter({ clearDate: NO_RANGE })}
                          >
                            <FilterDateRange
                              from={advFilter.clearDate.from}
                              to={advFilter.clearDate.to}
                              onChange={(from, to) => updateAdvFilter({ clearDate: { from, to } })}
                            />
                          </ColumnFilter>
                        </th>
                        <th className="py-3.5 px-3">RV/AV &amp; Batch</th>
                        <th className="py-3.5 px-3">
                          <ColumnFilter
                            label="สถานะ"
                            active={advState !== "all" || advSortCol === "status"}
                            onClear={() => {
                              setAdvState("all");
                              if (advSortCol === "status") {
                                setAdvSortCol("advNo");
                                setAdvSortDir("desc");
                              }
                              setAdvPage(1);
                            }}
                          >
                            <div className="flex gap-1 p-1 border-b border-slate-100" role="group" aria-label="เรียงสถานะ">
                              {([
                                ["desc", "มาก → น้อย"],
                                ["asc", "น้อย → มาก"],
                              ] as const).map(([dir, label]) => {
                                const on = advSortCol === "status" && advSortDir === dir;
                                return (
                                  <button
                                    key={dir}
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => {
                                      if (on) {
                                        setAdvSortCol("advNo");
                                        setAdvSortDir("desc");
                                      } else {
                                        setAdvSortCol("status");
                                        setAdvSortDir(dir);
                                      }
                                      setAdvPage(1);
                                    }}
                                    className={`flex-1 px-2 py-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${
                                      on ? "bg-[#0284c7] text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-100"
                                    }`}
                                    title="เรียงตามจำนวนวันค้างเคลียร์"
                                  >
                                    {label}
                                  </button>
                                );
                              })}
                            </div>
                            <FilterOptions
                              single
                              options={[
                                { key: "uncleared", label: "ยังไม่เคลียร์", count: advSummary.uncleared },
                                { key: "overdue", label: "ยังไม่เคลียร์ เกิน 5 วัน", count: advSummary.overdue },
                                { key: "cleared", label: "เคลียร์แล้ว", count: advSummary.cleared },
                              ]}
                              selected={[advState]}
                              onToggle={(k) => {
                                setAdvState(advState === k ? "all" : k);
                                setAdvPage(1);
                              }}
                            />
                          </ColumnFilter>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dce2e8] text-[13px] tabular-nums">
                      {pagedAdv.length === 0 && (
                        <tr>
                          <td colSpan={10} className="py-12 px-4 text-center text-[#526275]">
                            {!advQ.trim() && !advColumnFiltered && advSummary.uncleared === 0 && (advState === "uncleared" || advState === "overdue")
                              ? "ยังไม่มีรายการที่ยังไม่เคลียร์ในระบบ — อัปโหลด Advance Report ที่ออกแบบรวมทุกสถานะ เพื่อให้รายการเหล่านี้ขึ้น"
                              : "ไม่พบรายการที่ตรงกับเงื่อนไข"}
                          </td>
                        </tr>
                      )}
                      {pagedAdv.map((r, i) => {
                        return (
                          <tr
                            key={r.advNo}
                            tabIndex={0}
                            role="button"
                            aria-label={`เปิดดูงาน ${r.jobNo} ของเงินทดรองจ่าย ${r.advNo}`}
                            onClick={() => {
                              if (jobNoSet.has(r.jobNo)) {
                                openJob(r.jobNo);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (jobNoSet.has(r.jobNo)) {
                                  openJob(r.jobNo);
                                }
                              }
                            }}
                            className="hover:bg-slate-50 cursor-pointer focus-visible:outline-none focus-visible:bg-slate-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#073766]"
                          >
                            <td className="py-3 pl-4 pr-1 w-10 text-right text-[12px] text-slate-400 tabular-nums select-none">{(safeAdvPage - 1) * advPageSize + i + 1}</td>
                            <td className="py-3 px-4 font-mono font-bold text-[#073766] whitespace-nowrap">
                              <div>{r.advNo}</div>
                              <div className="text-[10.5px] font-normal text-slate-400">
                                By: {r.shipping}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-mono text-xs whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded border border-[#c5cfd9] bg-white font-semibold text-[#073766] whitespace-nowrap">
                                {r.jobNo}
                              </span>
                              {r.joinNo && (
                                <div className="text-[10.5px] text-slate-400 mt-0.5">
                                  Join: {r.joinNo}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 font-medium text-[#102238] max-w-[230px]">
                              <div className="truncate" title={r.payTo}>{r.payTo}</div>
                              {(r.obl || r.hbl) && (
                                <div className="text-[10.5px] font-mono text-slate-400 truncate">
                                  BL: {r.obl || r.hbl}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-[#526275] max-w-[220px] truncate" title={r.customer}>
                              {r.customer}
                            </td>
                            <td className="py-3 px-3 num text-[#526275] whitespace-nowrap">
                              {fmtDate(r.advDate)}
                            </td>
                            <td className="py-3 px-3 text-right font-semibold text-[#102238] whitespace-nowrap">
                              {fmtMoney(r.amount)}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs text-[#102238] whitespace-nowrap">
                              <div className="font-semibold">{r.clearNo}</div>
                              {r.clearDate && (
                                <div className="text-[10.5px] text-slate-500">
                                  {fmtDate(r.clearDate)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono text-xs text-[#526275] whitespace-nowrap">
                              <div>{r.recPayDocNo || "—"}</div>
                              {r.batchAdvNo && (
                                <div className="text-[10.5px] text-[#0d7a5f]">
                                  {r.batchAdvNo}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded whitespace-nowrap ${
                                  r.state === "cleared"
                                    ? "bg-[#e6f5f0] text-[#0d7a5f]"
                                    : r.state === "overdue"
                                    ? "bg-[#fdecec] text-[#c9252d]"
                                    : "bg-[#fff1e8] text-[#b45309]"
                                }`}
                              >
                                {r.state === "cleared"
                                  ? "เคลียร์แล้ว"
                                  : r.state === "overdue"
                                  ? `เกิน ${r.ageDays} วัน`
                                  : `รอเคลียร์ (${r.ageDays} วัน)`}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                <div className="px-4 py-3 border-t border-[#dce2e8] bg-[#f8fafc] flex items-center justify-between text-[13px] text-[#526275]">
                  <span>
                    หน้า <b className="text-[#102238]">{safeAdvPage}</b> จาก {advTotalPages} (ทั้งหมด {fmtNum(filteredAdvances.length)} รายการ)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={safeAdvPage <= 1}
                      onClick={() => setAdvPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded border border-[#c5cfd9] bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                    >
                      ก่อนหน้า
                    </button>
                    <button
                      type="button"
                      disabled={safeAdvPage >= advTotalPages}
                      onClick={() => setAdvPage((p) => Math.min(advTotalPages, p + 1))}
                      className="px-3 py-1 rounded border border-[#c5cfd9] bg-white disabled:opacity-40 hover:bg-slate-50 cursor-pointer"
                    >
                      ถัดไป
                    </button>
                  </div>
                </div>
              </section>
              </div>
            );
          })()}

          {/* VIEW: AIR/OCEAN FREIGHT */}
          {page === "freight" && (
            <FreightView
              dataset={freight}
              onDatasetChange={setFreight}
              showToast={showToast}
              initialQuery={freightQuery}
            />
          )}

          {/* VIEW: Statement of Account */}
          {page === "soa" && <SoaView showToast={showToast} initial={initialSoa} />}

          {/* VIEW: จำนวนงานรายบริษัท */}
          {page === "companies" && (
            <CompanyJobsView
              jobs={overviewJobs}
              onSelectJobNo={openJob}
              onOpenFreight={(jobNo) => {
                setFreightQuery(jobNo);
                setPage("freight");
              }}
            />
          )}

          {/* VIEW 5: UPLOAD & AUTO-UPDATE PIPELINE (STAGING SANDBOX) */}
          {page === "upload" && (
            <StagingUploadView
              jobs={jobs}
              transport={transport}
              onApplyUpload={(updatedJobs, summaryText, keepPage) => {
                setJobs(updatedJobs);
                if (!keepPage) setPage("overview");
                showToast(summaryText);
              }}
              onApplyTransportUpload={(updatedTransport, summaryText, keepPage) => {
                setTransport(updatedTransport);
                if (!keepPage) setPage("transport");
                showToast(summaryText);
              }}
              onSyncNow={() => handleSyncNow()}
              showToast={showToast}
            />
          )}

          {page === "activity" && <ActivityLogView />}

          {/* VIEW 6: DATA SAFETY & RECOVERY */}
          {page === "safety" && (
            <SafetyRecoveryView
              qualityAlerts={qualityAlerts}
              snapshots={snapshots}
              isSyncing={isSyncing}
              onSyncNow={() => handleSyncNow(true)}
              showToast={showToast}
              onSelectJobNo={(jobNo) => openJob(jobNo)}
            />
          )}
        </div>
      </main>
    </div>

    {/* --------------------------------------------------------------------
     * SLIDE-OVER DRAWER FOR JOB INSPECTION & WEB-TO-EXCEL EDITING
     * -------------------------------------------------------------------- */}
    <JobDrawer
      selectedJob={selectedJob}
      sameNoJobs={sameNoJobs}
      onSelectRow={(id) => {
        setDrawerInitialEdit(false);
        setSelectedJobId(id);
      }}
      onClose={() => {
        setDrawerInitialEdit(false);
        setSelectedJobNo(null);
      }}
      onJobUpdated={handleJobUpdated}
      showToast={showToast}
      initialEdit={drawerInitialEdit}
    />

    {/* --------------------------------------------------------------------
     * GLOBAL TOAST NOTIFICATION WITH SMOOTH SLIDE-UP & PROGRESS COUNTDOWN
     * -------------------------------------------------------------------- */}
    {toastMsg && (
      <div
        key={toastMsg}
        role="status"
        aria-live="polite"
        className="fixed bottom-5 right-5 z-50 bg-[#071a2f] text-white pl-4 pr-5 py-3 rounded-[10px] shadow-2xl border border-white/15 flex items-center gap-2.5 text-[13.5px] animate-toast-in overflow-hidden"
      >
        <span className="w-2.5 h-2.5 rounded-full bg-[#f56a22] animate-pulse shrink-0" />
        <span className="font-medium">{toastMsg}</span>
        <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/10 overflow-hidden">
          <div className="h-full bg-[#f56a22] animate-toast-progress" />
        </div>
      </div>
    )}
    </div>
  );
}
