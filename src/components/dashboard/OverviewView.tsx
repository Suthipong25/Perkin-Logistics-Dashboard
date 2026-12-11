"use client";

/**
 * ============================================================================
 * PERKIN LOGISTICS DASHBOARD — EXECUTIVE OVERVIEW VIEW
 * ============================================================================
 * คอมโพเนนต์หน้าภาพรวมหลัก (Executive Overview)
 * 
 * ความสามารถหลัก:
 * 1. แถบเลือกเดือนแบบเรียลไทม์ (Month Selector Filter Bar) เพื่อดูงานเฉพาะเดือน
 * 2. การ์ดตัวชี้วัดหลัก 4 ใบ (OverviewKpiCards):
 *    - งานขนส่งทั้งหมด (Total Jobs) พร้อม Progress bar สัดส่วนบริการ
 *    - อัตราปิดงานสำเร็จ (Completed Rate)
 *    - งานกำลังดำเนินการ (In Progress / Job Control / Job Waiting)
 *    - งานที่ต้องเร่งติดตาม (Action Required: เลยกำหนด ETD)
 * 3. สัดส่วนงานแยกตามบริการ (ServiceBreakdown) สลับมุมมองแถบสัดส่วนและตาราง Matrix
 * 4. กราฟแนวโน้มปริมาณงานรายเดือน (Monthly Trend Chart) แบบ SVG โต้ตอบได้
 * 5. ตารางงานค้างที่ต้องเร่งติดตาม (OverdueJobsTable)
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from "react";
import { JobRecord, TransportRecord } from "@/types/dashboard";
import {
  MONTH_FILTER_OPTIONS,
  fmtNum,
  fmtMonth,
  getJobMonth,
  daysOpen,
  isOpen,
  classifyJob,
  JobStage,
  tripStage,
  tripDay,
  isExportJob,
  isValidIso,
  withJoinDeadlines,
} from "@/lib/dashboard-helpers";
import TrendChart, { SERIES_LIST } from "./TrendChart";
import { FREIGHT_ROW_PREFIX, withoutFreightJobs } from "@/lib/freight-parser";
import { DailyCompleteCard } from "./overview/DailyComplete";
import { buildDayStats, useCompletedMap } from "./overview/useDailyComplete";

// งาน Freight (AIR/OCEAN) ติดตามในแท็บของตัวเอง ไม่นำมาแสดงในคิวงานค้างของทะเบียนชิปเมนต์
const isFreightRow = (j: JobRecord) => (j.id || "").startsWith(FREIGHT_ROW_PREFIX);
// เที่ยวรถนับตามวันส่งมอบจริง (Delivery Actually Date); ยังไม่ส่ง → ใช้วันส่งตามแผน
const tripActualDay = (t: TransportRecord) => String(t.deliveryActualDate || tripDay(t) || "");
import { Calendar } from "lucide-react";
import {
  OverviewKpiCards,
  ServiceBreakdown,
  OverdueJobsTable,
} from "./overview";

/** 4 กราฟแยกตามสถานะงาน (สีเดียวกับ Service Breakdown) */
const STAGE_CHARTS: { key: JobStage; label: string; color: string }[] = [
  { key: "Booking", label: "Job Booking Request by Job Date", color: "#8b5cf6" },
  { key: "Control", label: "Job Control by Clearing Date", color: "#0284c7" },
  { key: "Waiting", label: "Job Waiting by Closing Job", color: "#f56a22" },
  { key: "Completed", label: "Job Complete by INV", color: "#0d7a5f" },
];

export interface OverviewViewProps {
  /** รายการงานทั้งหมดจาก SharePoint / Data Store */
  jobs: JobRecord[];
  /** รายการรถขนส่ง (Transport) */
  transport?: TransportRecord[];
  /** เดือนที่กำลังกรองอยู่ เช่น "all", "2026-10" */
  monthFilter: string;
  /** ฟังก์ชันเปลี่ยนตัวกรองเดือน */
  setMonthFilter: (m: string) => void;
  /** ฟังก์ชันเปิดดูรายละเอียดงานผ่าน Drawer */
  onSelectJobNo: (jobNo: string, id?: string) => void;
  /** ฟังก์ชันนำทางไปยังตารางงานทั้งหมด (สามารถส่ง overdueOnly = true ได้) */
  onNavigateJobs: (overdueOnly?: boolean) => void;
  /** ไปหน้าทะเบียนชิปเมนต์ พร้อมกรองเฉพาะงานที่ปิดในวันที่เลือก (YYYY-MM-DD) */
  onNavigateCompletedDay: (day: string) => void;
}

export default function OverviewView({
  jobs,
  transport = [],
  monthFilter,
  setMonthFilter,
  onSelectJobNo,
  onNavigateJobs,
  onNavigateCompletedDay,
}: OverviewViewProps) {
  // การ์ด "ปิดงานวันนี้": นับชุดงานเดียวกับทะเบียนชิปเมนต์ (ไม่รวมงาน Freight) และไม่ขึ้นกับตัวกรองเดือน
  const shipmentJobs = useMemo(() => withoutFreightJobs(jobs), [jobs]);
  const { completedMap, today } = useCompletedMap(shipmentJobs);
  const dayStats = useMemo(() => buildDayStats(shipmentJobs, completedMap), [shipmentJobs, completedMap]);

  /* ==========================================================================
   * 1. COMPUTED STATISTICS (MEMOIZED)
   * คำนวณสรุปสถิติ KPI ตามเงื่อนไขเดือนที่เลือก เพื่อให้ Dashboard อัปเดตทันที
   * ========================================================================== */
  // งาน SH ที่ไม่มี ETA/ETD ของตัวเอง → ยืมจากงาน Join (เช่น SH… Join SI…)
  const jobsWithDeadline = useMemo(() => withJoinDeadlines(jobs), [jobs]);

  const stats = useMemo(() => {
    const jobs = jobsWithDeadline;
    const targetJobs =
      monthFilter === "all"
        ? jobs
        : jobs.filter((j) => getJobMonth(j) === monthFilter);
    const targetShipments = targetJobs.filter((j) => j.service !== "Transport");
    const targetTrips =
      monthFilter === "all" ? transport : transport.filter((t) => tripActualDay(t).startsWith(monthFilter));

    // 1.1 นับจำนวนงานตามสถานะหลัก
    const byStatus: Record<string, number> = {
      Completed: 0,
      "In Progress": 0,
      Cancelled: 0,
      Booking: 0,
    };

    // 1.2 นับจำนวนงานตามสถานะย่อยใน Excel (Job Control, Job Waiting, ฯลฯ)
    const byDetail: Record<string, number> = {
      Control: 0,
      Waiting: 0,
      Completed: 0,
      Cancelled: 0,
    };

    let overdue = 0;
    const customers = new Set<string>();

    for (const job of targetJobs) {
      byStatus[job.status] = (byStatus[job.status] || 0) + 1;
      if (job.statusDetail) {
        byDetail[job.statusDetail] = (byDetail[job.statusDetail] || 0) + 1;
      }
      if (job.consignee || job.customer) {
        customers.add(job.consignee || job.customer);
      }
      const age = daysOpen(job);
      if (job.service !== "Transport" && !isFreightRow(job) && isOpen(job) && age !== null && age > 0) overdue += 1;
    }

    // 1.3 จำแนกสถานะงานตามลำดับ FWD System (ดู classifyJob ด้านบน)

    // 1.4 สร้างรายการ 6 หมวดบริการ
    const matrixDefs = [
      { key: "SEA Import", name: "SEA Import", code: "SEA-IMP", color: "#073766", isTransport: false },
      { key: "SEA Export", name: "SEA Export", code: "SEA-EXP", color: "#f56a22", isTransport: false },
      { key: "AIR Import", name: "AIR Import", code: "AIR-IMP", color: "#0d7a5f", isTransport: false },
      { key: "AIR Export", name: "AIR Export", code: "AIR-EXP", color: "#5288b6", isTransport: false },
      { key: "Transport",  name: "Transport",  code: "TRN",     color: "#d97706", isTransport: true },
      { key: "Freight",    name: "Freight",    code: "FRT",     color: "#c07d53", isTransport: false },
    ];

    const matrixRows = matrixDefs.map((def) => {
      if (def.isTransport) {
        const count = (stage: string) => targetTrips.filter((t) => tripStage(t) === stage).length;
        return {
          ...def,
          total: targetTrips.length,
          booking: 0,
          control: count("Control"),
          waiting: 0,
          completed: count("Completed"),
          cancelled: count("Cancelled"),
        };
      }
      const list = targetShipments.filter(
        (j) => (j.service || "").toUpperCase() === def.key.toUpperCase()
      );
      const booking = list.filter((j) => classifyJob(j) === "Booking").length;
      const control = list.filter((j) => classifyJob(j) === "Control").length;
      const waiting = list.filter((j) => classifyJob(j) === "Waiting").length;
      const completed = list.filter((j) => classifyJob(j) === "Completed").length;
      return {
        ...def,
        total: list.length,
        booking,
        control,
        waiting,
        completed,
        // ใช้ classifyJob เหมือนสถานะอื่น เพื่อให้ Booking+Control+Waiting+Complete+Cancelled = Total
        cancelled: list.filter((j) => classifyJob(j) === "Cancelled").length,
      };
    });

    const matrixTotals = {
      total: matrixRows.reduce((acc, r) => acc + r.total, 0),
      booking: matrixRows.reduce((acc, r) => acc + r.booking, 0),
      control: matrixRows.reduce((acc, r) => acc + r.control, 0),
      waiting: matrixRows.reduce((acc, r) => acc + r.waiting, 0),
      completed: matrixRows.reduce((acc, r) => acc + r.completed, 0),
      cancelled: matrixRows.reduce((acc, r) => acc + (r.cancelled || 0), 0),
    };

    const services = matrixRows;

    // คำนวณงานค้างเลยกำหนด
    const allOverdueJobs = jobs
      .map((j) => ({ ...j, _age: daysOpen(j) }))
      .filter((j) => j.service !== "Transport" && isOpen(j) && j._age !== null && j._age > 0)
      .sort((a, b) => (b._age || 0) - (a._age || 0));

    const monthOverdueJobs = targetJobs
      .map((j) => ({ ...j, _age: daysOpen(j) }))
      .filter((j) => j.service !== "Transport" && isOpen(j) && j._age !== null && j._age > 0)
      .sort((a, b) => (b._age || 0) - (a._age || 0));

    const isShowingAllFallback =
      monthFilter !== "all" && monthOverdueJobs.length === 0 && allOverdueJobs.length > 0;

    // แสดงงานค้างทั้งหมด (Shipment + Freight)
    const exceptions = isShowingAllFallback
      ? allOverdueJobs
      : (monthOverdueJobs.length > 0 ? monthOverdueJobs : allOverdueJobs);

    const allOverdueCount = allOverdueJobs.length;
    // ชิปเมนต์ (ไม่รวมแถว Transport ในตารางงาน) + เที่ยวรถจากตารางเดินรถ
    const transportCount = targetTrips.length;
    const shipmentCount = targetShipments.length;
    const totalWithTransport = shipmentCount + transportCount;
    const total = totalWithTransport;
    const completed =
      targetShipments.filter((j) => j.status === "Completed").length +
      targetTrips.filter((t) => tripStage(t) === "Completed").length;
    const open =
      targetShipments.filter((j) => isOpen(j)).length +
      targetTrips.filter((t) => tripStage(t) === "Control").length;

    // แยก 3 ส่วนสำหรับ KPI: Shipment (SEA/AIR) · Transport (เที่ยวรถ) · Freight (แท็บ AIR/OCEAN FREIGHT)
    const isOverdueJob = (j: JobRecord) => {
      const age = daysOpen(j);
      return isOpen(j) && age !== null && age > 0;
    };
    const jobSegment = (list: JobRecord[]) => ({
      total: list.length,
      completed: list.filter((j) => j.status === "Completed").length,
      open: list.filter((j) => isOpen(j)).length,
      booking: list.filter((j) => classifyJob(j) === "Booking").length,
      control: list.filter((j) => classifyJob(j) === "Control").length,
      waiting: list.filter((j) => classifyJob(j) === "Waiting").length,
      overdue: list.filter(isOverdueJob).length as number | null,
    });
    const segments = {
      shipment: jobSegment(targetShipments.filter((j) => !isFreightRow(j))),
      freight: jobSegment(targetShipments.filter((j) => isFreightRow(j))),
      transport: {
        total: targetTrips.length,
        completed: targetTrips.filter((t) => tripStage(t) === "Completed").length,
        open: targetTrips.filter((t) => tripStage(t) === "Control").length,
        booking: 0,
        control: targetTrips.filter((t) => tripStage(t) === "Control").length,
        waiting: 0,
        overdue: null as number | null, // เที่ยวรถไม่มี ETD
      },
    };

    // ยอดหลักกล่อง "เลยกำหนด ETD" = Shipment + Freight ให้ตรงกับแถวแยกส่วน
    overdue = (segments.shipment.overdue || 0) + (segments.freight.overdue || 0);

    const bookingCount = matrixTotals.booking;
    const controlCount = matrixTotals.control;
    const waitingCount = matrixTotals.waiting;

    return {
      total,
      shipmentCount,
      transportCount,
      totalWithTransport,
      allJobsCount: jobs.length,
      allTransportCount: transport.length,
      completed,
      open,
      overdue,
      allOverdueCount,
      isShowingAllFallback,
      customers: customers.size,
      byStatus,
      byDetail,
      bookingCount,
      controlCount,
      waitingCount,
      services,
      segments,
      matrixRows,
      matrixTotals,
      exceptions,
    };
  }, [jobsWithDeadline, transport, monthFilter]);

  /* ==========================================================================
   * 1.1 MULTI-SERVICE & TRANSPORT TREND DATA (12 เดือน & รายวัน 1-31)
   * ========================================================================== */
  const THAI_MONTH_NAMES = [
    "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
    "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
  ];
  const THAI_MONTH_SHORT = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
  ];

  // นับงานแยกตามบริการของรายการงานที่ส่งเข้ามา
  const countByService = (list: JobRecord[], trips: TransportRecord[]) => {
    const si = list.filter((j) => j.service === "SEA Import").length;
    const se = list.filter((j) => j.service === "SEA Export").length;
    const ai = list.filter((j) => j.service === "AIR Import").length;
    const ae = list.filter((j) => (j.service || "").toUpperCase().includes("AIR EXP")).length;
    const trn = trips.length;
    const frt = list.filter((j) => j.service === "Freight").length;
    return {
      total: si + se + ai + ae + frt,
      seaImport: si,
      seaExport: se,
      airImport: ai,
      airExport: ae,
      transport: trn,
      freight: frt,
      completed:
        list.filter((j) => j.status === "Completed" && j.service !== "Transport").length +
        trips.filter((t) => tripStage(t) === "Completed").length,
    };
  };

  // วันที่อ้างอิงของงาน: Export ใช้ ETD, Import ใช้ ETA (ไม่มีค่อย fallback วันอื่น)
  const jobDayKey = (j: JobRecord) => {
    const s = (j.service || "").toLowerCase();
    const jn = (j.jobNo || "").toUpperCase();
    const isExp = s.includes("export") || /^(SH)?(SE|AE)/.test(jn);
    const isImp = s.includes("import") || /^(SH)?(SI|AI)/.test(jn);
    const d = isExp
      ? j.etd || j.eta || j.jobDate
      : isImp
        ? j.eta || j.etd || j.jobDate
        : j.etd || j.eta || j.jobDate;
    return String(d || "");
  };

  const buildMonths = (list: JobRecord[], trips: TransportRecord[]) =>
    Array.from({ length: 12 }, (_, idx) => {
      const mKey = `2026-${String(idx + 1).padStart(2, "0")}`;
      return {
        key: mKey,
        label: THAI_MONTH_SHORT[idx],
        fullLabel: `${THAI_MONTH_NAMES[idx]} 2026`,
        ...countByService(
          list.filter((j) => getJobMonth(j) === mKey),
          trips.filter((t) => tripActualDay(t).startsWith(mKey))
        ),
      };
    });

  // เลือก "ทุกเดือน" = แสดงรายวันของเดือนปัจจุบัน (เวลาไทย) ภายในช่วงข้อมูลปี 2026
  const currentMonth = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 7);
  const activeTargetMonth =
    monthFilter !== "all" ? monthFilter : currentMonth.startsWith("2026-") ? currentMonth : "2026-12";

  const buildDaily = (list: JobRecord[], trips: TransportRecord[]) => {
    const [year, month] = activeTargetMonth.split("-").map(Number);
    const daysInMonth = new Date(year || 2026, month || 11, 0).getDate();
    // จับงานทั้งหมดจากวัน ETD/ETA โดยตรง (ไม่อิงเดือนของชีต) — งานที่ ETD/ETA ตกเดือนนี้จะถูกนับครบ
    const monthJobs = list.filter((j) => jobDayKey(j).startsWith(activeTargetMonth));
    const monthName = THAI_MONTH_SHORT[(month || 11) - 1] || "";
    return Array.from({ length: daysInMonth }, (_, idx) => {
      const day = idx + 1;
      const dKey = `${activeTargetMonth}-${String(day).padStart(2, "0")}`;
      return {
        key: dKey,
        label: String(day),
        fullLabel: `วันที่ ${day} ${monthName} 2026`,
        ...countByService(
          monthJobs.filter((j) => jobDayKey(j).startsWith(dKey)),
          trips.filter((t) => tripActualDay(t).startsWith(dKey))
        ),
      };
    });
  };

  // ข้อมูลกราฟ Overall (รวมทุกสถานะงาน ทั้งรายวัน 1-31 และรายเดือน 1-12)
  const overallChart = useMemo(
    () => ({
      months: buildMonths(jobs, transport),
      daily: buildDaily(jobs, transport),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [jobs, transport, activeTargetMonth]
  );

  /* --------------------------------------------------------------------------
   * 4 กราฟสถานะ: นับตาม "วันที่งานเข้าแต่ละสถานะ" (สะสม ไม่หักออกเมื่องานเดินต่อ)
   * - Booking = Job Date, Control = Clear Date (ใช้ก่อนเสมอถ้ามี; ไม่มี → log → ETD/ETA)
   * - Waiting / Complete = วันที่จาก log ใน job_history; ไม่มี log → ประมาณจากวันเคลียร์
   * -------------------------------------------------------------------------- */
  const [stageLog, setStageLog] = useState<{ key: string; stage: JobStage; date: string }[]>([]);
  useEffect(() => {
    let alive = true;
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

  const stageCharts = useMemo(() => {
    const ORDER: JobStage[] = ["Booking", "Control", "Waiting", "Completed"];
    const firstDate = new Map<string, Map<JobStage, string>>();
    for (const e of stageLog) {
      if (!ORDER.includes(e.stage)) continue;
      const m = firstDate.get(e.key) ?? new Map<JobStage, string>();
      if (!m.has(e.stage)) m.set(e.stage, e.date);
      firstDate.set(e.key, m);
    }
    const iso = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");
    // วันอ้างอิงหลักจากข้อมูลงาน: Booking = Job Date, Control = Clear Date
    const fieldDate = (st: JobStage, j: JobRecord) =>
      st === "Booking" ? iso(j.jobDate) : st === "Control" ? iso(j.clearDate) : "";
    // ไม่มีวันอ้างอิงและไม่มี log → ประมาณ (Booking/Control ใช้ ETD ส่งออก / ETA นำเข้า)
    const estimate = (st: JobStage, j: JobRecord) => {
      const deadline = iso(jobDayKey(j));
      if (st === "Booking" || st === "Control") return deadline;
      return iso(j.clearDate) || deadline;
    };

    type Ev<T> = { item: T; date: string };
    const jobEv: Record<string, Ev<JobRecord>[]> = { Booking: [], Control: [], Waiting: [], Completed: [] };
    for (const j of jobsWithDeadline) {
      // แสดงเฉพาะงาน Shipment (ไม่รวม Transport และ Freight)
      if (j.service === "Transport" || j.service === "Freight" || isFreightRow(j)) continue;
      const logged = firstDate.get(String(j.id || ""));
      const cur = classifyJob(j);
      const reached = cur === "Cancelled" ? -1 : ORDER.indexOf(cur);
      ORDER.forEach((st, i) => {
        const date = fieldDate(st, j) || logged?.get(st) || (i <= reached ? estimate(st, j) : "");
        if (date) jobEv[st].push({ item: j, date });
      });
    }

    const pick = <T,>(ev: Ev<T>[], prefix: string) => ev.filter((e) => e.date.startsWith(prefix)).map((e) => e.item);
    const [year, month] = activeTargetMonth.split("-").map(Number);
    const daysInMonth = new Date(year || 2026, month || 11, 0).getDate();
    const monthName = THAI_MONTH_SHORT[(month || 11) - 1] || "";

    return STAGE_CHARTS.map((s) => {
      const je = jobEv[s.key] || [];
      const te: Ev<TransportRecord>[] = [];
      return {
        ...s,
        months: Array.from({ length: 12 }, (_, idx) => {
          const mKey = `2026-${String(idx + 1).padStart(2, "0")}`;
          return {
            key: mKey,
            label: THAI_MONTH_SHORT[idx],
            fullLabel: `${THAI_MONTH_NAMES[idx]} 2026`,
            ...countByService(pick(je, mKey), pick(te, mKey)),
          };
        }),
        daily: Array.from({ length: daysInMonth }, (_, idx) => {
          const day = idx + 1;
          const dKey = `${activeTargetMonth}-${String(day).padStart(2, "0")}`;
          return {
            key: dKey,
            label: String(day),
            fullLabel: `วันที่ ${day} ${monthName} 2026`,
            ...countByService(pick(je, dKey), pick(te, dKey)),
          };
        }),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsWithDeadline, transport, activeTargetMonth, stageLog]);

  /* ==========================================================================
   * 2. RENDER UI
   * ========================================================================== */
  return (
    <div className="space-y-6">
      {/* SECTION 1: FREIGHT TIMELINE SCRUBBER (แถบเลือกเดือนปฏิบัติการ) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3.5 px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-slate-700 font-semibold text-xs tracking-wide uppercase">
            <Calendar className="w-4 h-4 text-[#f56a22]" />
            <span>รอบเดือนปฏิบัติการ:</span>
          </div>

          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="ตัวกรองรอบเดือนปฏิบัติการ"
          >
            {MONTH_FILTER_OPTIONS.map((opt) => {
              const active = monthFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMonthFilter(opt.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 cursor-pointer ${
                    active
                      ? "bg-[#0c2340] text-white shadow-xs"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="text-xs text-slate-500 font-mono flex items-center gap-2">
          <span>
            แสดงผล: <strong>{monthFilter === "all" ? "ทั้งหมด 12 เดือน" : fmtMonth(monthFilter)}</strong>
          </span>
          <span className="text-slate-300">•</span>
          <span>
            รวม <strong>{fmtNum(stats.total)}</strong> งาน
          </span>
        </div>
      </div>

      {/* SECTION 2: OPERATIONAL METRIC STRIP (ศูนย์ควบคุมชิปเมนต์ 4 เสาหลัก) */}
      <OverviewKpiCards
        stats={stats}
        onNavigateJobs={onNavigateJobs}
        extra={
          <DailyCompleteCard
            stats={dayStats}
            today={today}
            selectedDay={null}
            onSelectDay={(day) => onNavigateCompletedDay(day ?? today)}
            hint="ชี้แท่งเพื่อดูรายวัน · คลิกเพื่อดูงานในทะเบียนชิปเมนต์"
          />
        }
      />

      {/* SECTION 3: SERVICE BREAKDOWN (สัดส่วน 6 บริการหลัก: Bars vs Matrix) */}
      <ServiceBreakdown monthFilter={monthFilter} stats={stats} />

      {/* SECTION 3.5: กราฟภาพรวมรายวัน (Daily Overall Volume Trend — วันที่ 1 - 31) */}
      <section className="bg-white rounded-xl border border-slate-200/90 p-5 lg:p-6 flex flex-col shadow-xs">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-[#0c2340]">
              ภาพรวมปริมาณงานรายวัน (Daily Overall Trend — ทุกวัน วันที่ 1–31)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ปริมาณงานรวมทุกสถานะในแต่ละวัน แยกสีตามประเภทบริการ (SEA Import, SEA Export, AIR Import, AIR Export, Transport, Freight) · สลับดูรายเดือนได้
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-[#073766] bg-[#eaf4fc] px-2.5 py-1 rounded-md border border-[#073766]/15">
            รอบเดือน: {fmtMonth(activeTargetMonth)}
          </span>
        </div>
        <TrendChart
          defaultViewMode="daily"
          monthsData={overallChart.months}
          dailyData={overallChart.daily}
          activeMonth={monthFilter}
          onSelectMonth={(m) => setMonthFilter(m)}
        />
      </section>

      {/* SECTION 4: 4 กราฟแนวโน้มแยกตามสถานะงาน (Booking / Control / Waiting / Complete) */}
      <section className="bg-white rounded-xl border border-slate-200/90 p-5 lg:p-6 flex flex-col shadow-xs">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-bold text-[#0c2340]">
              แนวโน้มปริมาณงานตามสถานะ 2026
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {monthFilter === "all"
                ? "รายเดือน ม.ค.–ธ.ค. · คลิกแท่งเพื่อดูรายวันของเดือนนั้น"
                : `รายวัน 1–31 · ${fmtMonth(monthFilter)}`}
              {" · นับตามวันที่งานเข้าแต่ละสถานะ (สะสม งานที่เดินต่อยังนับในสถานะเดิม)"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-600">
            {SERIES_LIST.filter((s) => !["total", "transport", "freight"].includes(s.key)).map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {stageCharts.map((s) => (
            <div key={s.key} className="rounded-lg border border-slate-200 p-4">
              <TrendChart
                compact
                title={s.label}
                accent={s.color}
                monthsData={s.months}
                dailyData={s.daily}
                activeMonth={monthFilter}
                onSelectMonth={(m) => setMonthFilter(m)}
              />
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 5: ACTIONABLE OVERDUE EXCEPTIONS TABLE */}
      <OverdueJobsTable
        monthFilter={monthFilter}
        setMonthFilter={setMonthFilter}
        stats={stats}
        onSelectJobNo={onSelectJobNo}
        onNavigateJobs={onNavigateJobs}
      />
    </div>
  );
}
