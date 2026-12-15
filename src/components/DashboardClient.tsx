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
import {
  withJoinDeadlines,
  withJoinBookingStatus,
} from "@/lib/dashboard-helpers";
import { withJoinAdvancedStatus } from "@/domain/jobs/job-status";
import { PAGE_KEYS, type PageKey as AppPageKey } from "@/lib/permissions";

// นำเข้าคอมโพเนนต์ย่อยที่แยกส่วนไว้ในโฟลเดอร์ src/components/dashboard/
// หน้าแรก (ภาพรวม) และ JobDrawer (แสดงทุกหน้า) โหลดมากับไฟล์หลัก — หน้าอื่นแยกไฟล์ JS โหลดเมื่อเปิดหน้านั้น
import dynamic from "next/dynamic";
import OverviewView from "./dashboard/OverviewView";
import JobDrawer from "./dashboard/JobDrawer";
import type { SoaSnapshot } from "@/lib/soa-parser";
import AdvancesView, { useAdvancesView } from "./dashboard/AdvancesView";
import { useDeferredDatasets } from "./dashboard/useDeferredDatasets";
import { TableSkeleton } from "./dashboard/Skeleton";

const viewLoading = () => <TableSkeleton />;
const JobsTable = dynamic(() => import("./dashboard/JobsTable"), { loading: viewLoading });
const TransportTable = dynamic(() => import("./dashboard/TransportTable"), { loading: viewLoading });
const SafetyRecoveryView = dynamic(() => import("./dashboard/SafetyRecoveryView"), { loading: viewLoading });
const StagingUploadView = dynamic(
  () => import("./dashboard/StagingUploadView").then((m) => m.StagingUploadView),
  { loading: viewLoading },
);
const FreightView = dynamic(() => import("./dashboard/FreightView"), { loading: viewLoading });
const CompanyJobsView = dynamic(() => import("./dashboard/CompanyJobsView"), { loading: viewLoading });
const SoaView = dynamic(() => import("./dashboard/SoaView"), { loading: viewLoading });
const ActivityLogView = dynamic(() => import("./dashboard/ActivityLogView"), { loading: viewLoading });
import type { DeferrableDataset } from "@/lib/page-data";
import {
  freightToJobRecord,
  mergeFreightIntoJobs,
  withoutFreightJobs,
  type FreightDataset,
} from "@/lib/freight-parser";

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
  RefreshCw,
  FileSpreadsheet,
  LogOut,
  History,
  X,
} from "lucide-react";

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
  /** ข้อมูลชุดที่ไม่ได้ส่งมากับหน้าแรก (ดึงทีหลังผ่าน /api/dashboard?include=...) */
  deferredData?: readonly DeferrableDataset[];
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
  deferredData = [],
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
  const [transport, setTransport] =
    useState<TransportRecord[]>(initialTransport);
  const [advances, setAdvances] = useState<AdvanceRecord[]>(initialAdvances);
  const [freight, setFreight] = useState<FreightDataset>(
    initialFreight ?? { records: [], generatedAt: "", sources: [] },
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
    },
  );
  const [snapshots, setSnapshots] = useState<SnapshotManifestEntry[]>(
    initialSnapshots || [],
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
    initialJobNo || null,
  );

  // id ของแถวที่เลือก (เลขงานซ้ำได้ จึงใช้ jobNo อย่างเดียวไม่พอ)
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  // ใช้ initialEdit เฉพาะการเปิดครั้งแรกจาก deep-link (?edit=1) แล้วรีเซ็ตทันทีเมื่อเปิดงานอื่นหรือปิด Drawer
  const [drawerInitialEdit, setDrawerInitialEdit] = useState<boolean>(
    Boolean(initialEdit),
  );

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

  // คำค้นเริ่มต้นของแท็บ Freight เมื่อเปิดงานมาจากหน้ารายบริษัท
  const [freightQuery, setFreightQuery] = useState("");

  // ค้นหา Job Record ที่กำลังเลือกเปิดดูใน Drawer + ดัชนี O(1) สำหรับหน้า Advances
  // หน้าภาพรวม: หมวด Freight ใช้งาน AIR/OCEAN จากแท็บ AIR/OCEAN FREIGHT (ไม่นับเลขงานซ้ำ)
  // งาน SH… ที่ Join กับงานที่ยังเป็น Job Booking Request (รายงาน Booking ของชิปปิ้ง) → แสดงเป็น Booking Request
  const statusJobs = useMemo(
    () =>
      withJoinBookingStatus(
        jobs,
        jobs,
        freight.records.map(freightToJobRecord),
      ),
    [jobs, freight],
  );
  // แถว Freight ที่ PDF สรุปงานยังไม่อัปเดต → ยืมขั้นที่ไกลกว่าจากงานชิปปิ้งที่ JOIN NO ชี้มา
  const overviewJobs = useMemo(
    () =>
      withJoinAdvancedStatus(
        mergeFreightIntoJobs(statusJobs, freight.records),
        statusJobs,
      ),
    [statusJobs, freight],
  );
  // ทะเบียนชิปเมนต์: ไม่แสดงงาน Freight (SI/SE/AI/AE) — ดูได้ในแท็บ AIR/OCEAN FREIGHT
  // แต่ยังยืม ETA/ETD จากงาน Join (รวม Freight) เหมือนหน้าภาพรวม เพื่อให้นับงานเลยกำหนดตรงกัน
  const shipmentJobs = useMemo(
    () => withJoinDeadlines(withoutFreightJobs(statusJobs), overviewJobs),
    [statusJobs, overviewJobs],
  );

  const sameNoJobs = useMemo(
    () => (selectedJobNo ? jobs.filter((j) => j.jobNo === selectedJobNo) : []),
    [jobs, selectedJobNo],
  );
  const selectedJob =
    sameNoJobs.find((j) => selectedJobId && j.id === selectedJobId) ||
    sameNoJobs[0] ||
    null;

  const jobNoSet = useMemo(
    () => new Set(jobs.map((j) => j.jobNo).filter(Boolean)),
    [jobs],
  );

  // state ตัวกรอง/ยอดสรุปของหน้าเงินทดรองจ่าย (อยู่ที่นี่เพื่อไม่ให้รีเซ็ตเมื่อสลับหน้า)
  const advancesView = useAdvancesView(advances);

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

  // เที่ยวรถ / เงินทดรองจ่ายที่ไม่ได้มากับหน้าแรก → ดึงทีหลังเมื่อจำเป็น
  const deferred = useDeferredDatasets({
    initialDeferred: deferredData,
    page,
    setTransport,
    setAdvances,
    showToast,
  });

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
        deferred.markLoaded([
          ...(Array.isArray(data.transport) ? (["transport"] as const) : []),
          ...(Array.isArray(data.advances) ? (["advances"] as const) : []),
        ]);
        if (data.qualityAlerts) setQualityAlerts(data.qualityAlerts);
        if (Array.isArray(data.snapshots)) setSnapshots(data.snapshots);
        setIsStale(false);
        if (!silent) {
          showToast(
            `ซิงก์ข้อมูลสดจาก SharePoint สำเร็จ (${
              data.totalJobs ?? data.jobs?.length ?? 0
            } งาน)`,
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
        (updatedJob.id ? j.id === updatedJob.id : j.jobNo === updatedJob.jobNo)
          ? updatedJob
          : j,
      ),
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
                  style={{
                    height: "28px",
                    maxHeight: "28px",
                    width: "auto",
                    objectFit: "contain",
                  }}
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
              {
                id: "upload",
                label: "นำเข้าและประมวลผลไฟล์",
                icon: UploadCloud,
              },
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
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? "text-[#f56a22]" : "text-slate-400"}`}
                    />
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
            <div className="text-sm font-semibold truncate">
              {currentUser || "—"}
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" }).catch(
                () => null,
              );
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
            <div
              role="alert"
              className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900"
            >
              เชื่อมต่อฐานข้อมูลไม่ได้ ข้อมูลที่แสดงเป็นข้อมูลสำรองซึ่งอาจเก่า
              กรุณางดแก้ไขหรืออัปโหลด แล้วกด “รีเฟรชข้อมูล” อีกครั้ง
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

            {/* หน้าที่รอข้อมูลชุดที่โหลดทีหลัง (เที่ยวรถ / เงินทดรองจ่าย) */}
            {deferred.waitingFor(page) && <TableSkeleton />}

            {/* VIEW 3: INLAND TRANSPORT FLEET */}
            {page === "transport" && !deferred.waitingFor(page) && (
              <TransportTable
                transport={transport}
                onSelectJobNo={(jobNo) => openJob(jobNo)}
              />
            )}

            {/* VIEW 4: SHIPPING ADVANCES & CLEARING */}
            {page === "advances" && !deferred.waitingFor(page) && (
              <AdvancesView
                view={advancesView}
                jobNoSet={jobNoSet}
                onSelectJobNo={openJob}
                onImported={setAdvances}
                showToast={showToast}
              />
            )}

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
            {page === "soa" && (
              <SoaView showToast={showToast} initial={initialSoa} />
            )}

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
            {page === "upload" && !deferred.waitingFor(page) && (
              <StagingUploadView
                jobs={jobs}
                transport={transport}
                onApplyUpload={(updatedJobs, summaryText, keepPage) => {
                  setJobs(updatedJobs);
                  if (!keepPage) setPage("overview");
                  showToast(summaryText);
                }}
                onApplyTransportUpload={(
                  updatedTransport,
                  summaryText,
                  keepPage,
                ) => {
                  setTransport(updatedTransport);
                  if (!keepPage) setPage("transport");
                  showToast(summaryText);
                }}
                onSyncNow={() => handleSyncNow()}
                showToast={showToast}
                freight={freight}
                onFreightChange={setFreight}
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
