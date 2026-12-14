"use client";

/**
 * ============================================================================
 * SOA — Statement of Account (Overseas Agents AR & AP)
 * ============================================================================
 * Tabs: Overview (CN/DN/PAID/Total ราย 12 เดือน) · All Data (ทุกแถวใน RAW DATA แยก CN/DB/PAID) · Summary · Payable (CN) · Receivable (DB) · Aging · Forecast
 * คลิกชื่อบริษัทเพื่อดู Agent Statement
 * โหลดข้อมูลจาก /api/soa เมื่อเปิดหน้านี้เท่านั้น (ไม่ฝังมากับหน้าอื่น)
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, FileSpreadsheet, UploadCloud, X } from "lucide-react";
import {
  agentRows,
  agingBucket,
  buildDocuments,
  monthlyMatrix,
  SoaDocument,
  SoaSnapshot,
  soaWarnings,
  summarize,
  soaYears,
  summarizeByAgent,
  unbilledForecast,
} from "@/lib/soa-parser";
import SoaOverview, { OVERVIEW_ROWS, OverviewSort } from "./SoaOverview";
import { fmtDate, fmtNum } from "@/lib/dashboard-helpers";
import ColumnFilter, { countOptions, FilterOptions, FilterText } from "./ColumnFilter";

type Section = "all" | "CN" | "DB" | "PAID";
type Tab = "overview" | "rows" | "summary" | "payable" | "receivable" | "aging" | "forecast";
type Status = "open" | "settled" | "all";
type Preview = {
  fileName: string;
  next: { rows: number; payable: number; receivable: number; net: number };
  current: Preview["next"] | null;
};
type Cell = string | number;

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "rows", label: "All Data" },
  { id: "summary", label: "Summary" },
  { id: "payable", label: "Payable (CN)" },
  { id: "receivable", label: "Receivable (DB)" },
  { id: "aging", label: "Aging" },
  { id: "forecast", label: "Forecast" },
];
const SECTIONS: { id: Section; label: string; hint: string }[] = [
  { id: "all", label: "All", hint: "ทุกแถวตามลำดับในไฟล์" },
  { id: "CN", label: "CN", hint: "เราเป็นหนี้เขา" },
  { id: "DB", label: "DB", hint: "เราเป็นเจ้าหนี้ ลูกค้าค้างชำระเรา" },
  { id: "PAID", label: "PAID", hint: "จ่ายหนี้แล้ว" },
];
const AGING = ["Current Month", "1 Month", "2 Months", "3+ Months"];
const PAGE_SIZE = 50;

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (n: number) => (n > 0.004 ? `+${money(n)}` : money(n));
const plus = (n: number) => (n >= 0.005 ? `+${money(n)}` : money(n));
const GREEN = "text-[#0d7a5f]";
type NameSort = "" | "asc" | "desc";
/** เรียงตามชื่อ Agent เมื่อผู้ใช้เลือก A→Z / Z→A (ไม่เลือก = คงลำดับเดิม) */
const byName = <T,>(list: T[], dir: NameSort, name: (x: T) => string) =>
  dir ? [...list].sort((a, b) => (dir === "asc" ? 1 : -1) * name(a).localeCompare(name(b))) : list;
const netColor = (n: number) => (n > 0.004 ? "text-[#0d7a5f]" : n < -0.004 ? "text-[#c9252d]" : "text-slate-500");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const periodLabel = (p: string) => (p ? `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}` : "—");
const dates = (s: string) => (s ? s.split(", ").map((d) => (/^\d{4}-/.test(d) ? fmtDate(d) : d)).join(", ") : "—");
const toggle = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]);

/** ข้อมูลชุดล่าสุดที่เบราว์เซอร์เคยได้ — กลับมาหน้านี้แสดงได้ทันที (เขียนค่าใน effect เท่านั้น จึงไม่ค้างฝั่ง server) */
let lastSnapshot: SoaSnapshot | null | undefined;

export default function SoaView({ showToast, initial }: { showToast: (msg: string) => void; initial?: SoaSnapshot | null }) {
  const [start] = useState(() => (lastSnapshot !== undefined ? lastSnapshot : initial));
  const [snapshot, setSnapshot] = useState<SoaSnapshot | null>(start ?? null);
  const [loading, setLoading] = useState(start === undefined);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("overview");
  const [agent, setAgent] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("open");
  const [agents, setAgents] = useState<string[]>([]);
  const [docQ, setDocQ] = useState("");
  const [jobQ, setJobQ] = useState("");
  const [months, setMonths] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [section, setSection] = useState<Section>("all");
  const [nameSort, setNameSort] = useState<NameSort>("");
  const [year, setYear] = useState(0);
  const [sort, setSort] = useState<OverviewSort>({ key: "total", dir: "desc" });
  const [showWarnings, setShowWarnings] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);

  useEffect(() => {
    // ได้ข้อมูลมาพร้อมหน้าแล้ว ไม่ต้องดึงซ้ำ
    if (lastSnapshot === undefined && initial !== undefined) {
      lastSnapshot = initial;
      return;
    }
    const controller = new AbortController();
    fetch("/api/soa", { cache: "no-store", signal: controller.signal })
      .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }))
      .then(({ ok, status, body: d }) => {
        if (controller.signal.aborted) return;
        if (ok && d.ok) {
          lastSnapshot = d.snapshot;
          setSnapshot(d.snapshot);
        } else if (start === undefined) setError(d.error || `โหลดข้อมูลไม่สำเร็จ (HTTP ${status})`);
        else showToast("อัปเดตข้อมูล SOA ไม่สำเร็จ แสดงข้อมูลที่โหลดไว้ก่อนหน้า");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        if (start === undefined) setError("โหลดข้อมูลไม่สำเร็จ");
        else showToast("อัปเดตข้อมูล SOA ไม่สำเร็จ แสดงข้อมูลที่โหลดไว้ก่อนหน้า");
      })
      .finally(() => !controller.signal.aborted && setLoading(false));
    return () => {
      controller.abort();
    };
  }, []);

  const docs = useMemo(() => (snapshot ? buildDocuments(snapshot) : []), [snapshot]);
  const docTotals = useMemo(() => summarize(docs), [docs]);
  const byAgent = useMemo(() => agentRows(docs), [docs]);
  const totals = useMemo(() => summarizeByAgent(byAgent), [byAgent]);
  const warnings = useMemo(() => (snapshot ? soaWarnings(snapshot, today) : []), [snapshot, today]);
  const forecast = useMemo(() => (snapshot ? unbilledForecast(snapshot) : []), [snapshot]);
  const years = useMemo(() => soaYears(snapshot?.entries ?? []), [snapshot]);
  const curYear = years.includes(year) ? year : years[0] ?? new Date().getFullYear();
  const matrix = useMemo(() => monthlyMatrix(snapshot?.entries ?? [], curYear), [snapshot, curYear]);
  const overviewAgents = useMemo(() => {
    const dir = sort.dir === "asc" ? 1 : -1;
    return matrix.agents.filter((a) => agents.length === 0 || agents.includes(a.agent)).sort((a, b) =>
      sort.key === "name"
        ? dir * a.agent.localeCompare(b.agent)
        : dir * (a.row.total[12] - b.row.total[12]) || a.agent.localeCompare(b.agent)
    );
  }, [matrix, sort, agents]);

  const resetFilters = () => {
    setStatus("open");
    setAgents([]);
    setDocQ("");
    setJobQ("");
    setMonths([]);
    setSection("all");
    setNameSort("");
    setPage(1);
  };
  const changeTab = (t: Tab) => {
    setTab(t);
    setAgent(null);
    resetFilters();
  };
  const openStatement = (name: string) => {
    resetFilters();
    setStatus("all");
    setAgent(name);
  };

  /* ---------- ชุดข้อมูลของตารางเอกสาร ---------- */
  const kind = tab === "payable" ? "CN" : "DB";
  const scope = useMemo(
    () => (agent ? docs.filter((d) => d.agent === agent) : docs.filter((d) => d.kind === kind)),
    [docs, agent, kind]
  );
  const filteredDocs = useMemo(() => {
    const dk = docQ.trim().toUpperCase();
    const jk = jobQ.trim().toUpperCase();
    return scope
      .filter(
        (d) =>
          (status === "all" || (status === "open") === d.open) &&
          (agents.length === 0 || agents.includes(d.agent)) &&
          (months.length === 0 || months.includes(periodLabel(d.period))) &&
          (!dk || d.docNo.toUpperCase().includes(dk)) &&
          (!jk || d.jobNo.toUpperCase().includes(jk))
      )
      .sort((a, b) => (agent ? a.period.localeCompare(b.period) : b.period.localeCompare(a.period)) || a.docNo.localeCompare(b.docNo));
  }, [scope, status, agents, months, docQ, jobQ, agent]);
  const sortedDocs = useMemo(() => (agent ? filteredDocs : byName(filteredDocs, nameSort, (d) => d.agent)), [filteredDocs, nameSort, agent]);
  const filteredAgents = useMemo(
    () =>
      byAgent
        .filter(
          (r) =>
            (agents.length === 0 || agents.includes(r.agent)) &&
            (status === "all" || (status === "open") === r.openDocs > 0)
        )
        .sort((a, b) => a.net - b.net || a.agent.localeCompare(b.agent)),
    [byAgent, agents, status]
  );
  const sortedAgents = useMemo(() => byName(filteredAgents, nameSort, (r) => r.agent), [filteredAgents, nameSort]);
  const aging = useMemo(() => {
    const map = new Map<string, { agent: string; kind: "CN" | "DB"; buckets: number[]; total: number }>();
    for (const d of docs) {
      if (!d.open) continue;
      const key = `${d.agent}|${d.kind}`;
      const r = map.get(key) || { agent: d.agent, kind: d.kind, buckets: [0, 0, 0, 0], total: 0 };
      r.buckets[agingBucket(d.period, today)] += d.balance;
      r.total += d.balance;
      map.set(key, r);
    }
    return Array.from(map.values())
      .filter((r) => agents.length === 0 || agents.includes(r.agent))
      .sort((a, b) => a.kind.localeCompare(b.kind) || b.total - a.total);
  }, [docs, agents, today]);
  const sortedAging = useMemo(
    () => (nameSort ? [...aging].sort((a, b) => a.kind.localeCompare(b.kind) || (nameSort === "asc" ? 1 : -1) * a.agent.localeCompare(b.agent)) : aging),
    [aging, nameSort]
  );

  /* ---------- All Data: ทุกแถวของ RAW DATA ไม่รวมยอด ---------- */
  const lines = useMemo(() => {
    const open = new Set(docs.filter((d) => d.open).map((d) => JSON.stringify([d.agent, d.docNo, d.jobNo])));
    return (snapshot?.entries ?? []).map((e) => ({
      ...e,
      monthLabel: periodLabel(e.year && e.month ? `${e.year}-${String(e.month).padStart(2, "0")}` : ""),
      unpaid: e.type !== "PAID" && open.has(JSON.stringify([e.agent, e.docNo, e.jobNo])),
    }));
  }, [snapshot, docs]);
  const matchedLines = useMemo(() => {
    const dk = docQ.trim().toUpperCase();
    const jk = jobQ.trim().toUpperCase();
    return lines.filter(
      (e) =>
        (agents.length === 0 || agents.includes(e.agent)) &&
        (months.length === 0 || months.includes(e.monthLabel)) &&
        (!dk || e.docNo.toUpperCase().includes(dk)) &&
        (!jk || e.jobNo.toUpperCase().includes(jk))
    );
  }, [lines, agents, months, docQ, jobQ]);
  const shownLines = byName(section === "all" ? matchedLines : matchedLines.filter((e) => e.type === section), nameSort, (e) => e.agent);
  const shownForecast = byName(forecast, nameSort, (f) => f.agent);

  const totalPages = Math.max(1, Math.ceil(sortedDocs.length / PAGE_SIZE));
  const curPage = Math.min(page, totalPages);
  const pagedDocs = agent ? sortedDocs : sortedDocs.slice((curPage - 1) * PAGE_SIZE, curPage * PAGE_SIZE);
  const filtered = Boolean(nameSort) || agents.length > 0 || months.length > 0 || Boolean(docQ || jobQ) || section !== "all" || status !== (agent ? "all" : "open");

  /* ---------- Export Excel: ส่งออกตารางที่กำลังแสดง ---------- */
  async function exportExcel() {
    let rows: Record<string, Cell>[];
    let name: string = agent ? `Statement ${agent}` : TABS.find((t) => t.id === tab)!.label;
    if (!agent && tab === "overview") {
      name = `${name} ${curYear}`;
      const MONTH_KEYS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Total"];
      const line = (agentName: string, row: typeof matrix.all) =>
        OVERVIEW_ROWS.map((r) => ({
          "Agent Name": agentName, Type: r.label,
          ...Object.fromEntries(MONTH_KEYS.map((m, i) => [m, row[r.id][i]])),
        }));
      rows = [...line("ALL", matrix.all), ...overviewAgents.flatMap((a) => line(a.agent, a.row))];
    } else if (!agent && tab === "rows") {
      if (section !== "all") name = `${name} ${section}`;
      rows = shownLines.map((e) => ({
        "Supplier Name": e.agent, "DB/CR No": e.docNo, "Job No.": e.jobNo, Year: e.year, Month: e.month,
        Amount: e.amount, Type: e.type, UN: e.unpaid ? "UN" : "", "Paid Date": e.paidDate,
      }));
    } else if (!agent && tab === "summary") {
      rows = sortedAgents.map((r) => ({
        "Agent Name": r.agent, "Payable (CN)": r.payable, "Receivable (DB)": r.receivable,
        "Net Balance": r.net, "Open Documents": r.openDocs, "Oldest Month": periodLabel(r.oldest),
      }));
    } else if (!agent && tab === "aging") {
      rows = sortedAging.map((r) => ({
        "Agent Name": r.agent, Type: r.kind,
        ...Object.fromEntries(AGING.map((l, i) => [l, Math.round(r.buckets[i] * 100) / 100])),
        Total: Math.round(r.total * 100) / 100,
      }));
    } else if (!agent && tab === "forecast") {
      rows = shownForecast.map((f) => ({
        "Job No.": f.jobNo, Agent: f.agent, Consignee: f.consignee, ETD: f.etd, ETA: f.eta,
        Amount: f.amount, Currency: f.currency, "Sale Name": f.sale, Term: f.term,
      }));
    } else {
      rows = sortedDocs.map((d) => ({
        "Agent Name": d.agent, Type: d.kind, "Document No.": d.docNo, "Job No.": d.jobNo, Month: periodLabel(d.period),
        Amount: d.amount, Settled: d.paid, Balance: d.balance, "Settled Date": d.paidDate, Currency: d.currency,
        Status: d.open ? "Outstanding" : "Settled",
      }));
    }
    if (rows.length === 0) return showToast("ไม่มีรายการให้ส่งออก");
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "SOA");
    name = name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80);
    XLSX.writeFile(wb, `SOA ${name} ${today}.xlsx`);
  }

  /* ---------- Upload ---------- */
  async function upload(f: File, apply: boolean) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", f);
      if (apply) form.append("apply", "true");
      const res = await fetch("/api/soa", { method: "POST", body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
      if (apply) {
        lastSnapshot = d.snapshot;
        setSnapshot(d.snapshot);
        setError("");
        setFile(null);
        setPreview(null);
        changeTab("overview");
        showToast("บันทึกข้อมูล SOA แล้ว");
      } else {
        setFile(f);
        setPreview(d.preview);
      }
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  // แท็บ Overview ใช้ลำดับจาก `sort` (เรียงตาม Total หรือชื่อ) ส่วนแท็บอื่นใช้ nameSort
  const onOverview = !agent && tab === "overview";
  const curNameSort: NameSort = onOverview ? (sort.key === "name" ? sort.dir : "") : nameSort;
  const pickNameSort = (k: "asc" | "desc") => {
    if (onOverview) setSort(sort.key === "name" && sort.dir === k ? { key: "total", dir: "desc" } : { key: "name", dir: k });
    else setNameSort((p) => (p === k ? "" : k));
    setPage(1);
  };
  const agentFilter = (names: string[], label = "Agent Name") => (
    <ColumnFilter
      label={curNameSort ? `${label} ${curNameSort === "asc" ? "A→Z" : "Z→A"}` : label}
      active={agents.length > 0 || Boolean(nameSort)}
      onClear={() => {
        setAgents([]);
        setNameSort("");
      }}
    >
      <div className="px-2 pt-2 flex items-center gap-1.5" role="group" aria-label="เรียงชื่อ">
        <span className="text-slate-500 mr-1">เรียงชื่อ</span>
        {(
          [
            ["asc", "A→Z"],
            ["desc", "Z→A"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            type="button"
            aria-pressed={curNameSort === k}
            onClick={() => pickNameSort(k)}
            className={`h-7 px-2.5 rounded-md border font-semibold cursor-pointer ${
              curNameSort === k ? "border-[#f56a22] bg-[#fff4ee] text-[#b4460f]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {l}
          </button>
        ))}
      </div>
      <FilterOptions
        searchable
        options={countOptions(names)}
        selected={agents}
        onToggle={(k) => {
          setAgents((p) => toggle(p, k));
          setPage(1);
        }}
      />
    </ColumnFilter>
  );
  const textFilter = (label: string, value: string, set: (v: string) => void, hint: string) => (
    <ColumnFilter label={label} active={Boolean(value)} onClear={() => set("")}>
      <FilterText
        value={value}
        onChange={(v) => {
          set(v);
          setPage(1);
        }}
        placeholder={hint}
      />
    </ColumnFilter>
  );

  const showDocs = Boolean(agent) || tab === "payable" || tab === "receivable";
  const agentTotals = agent ? summarize(scope) : null;

  return (
    <div className="space-y-4">
      {/* KPI */}
      <section className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        <Kpi label="Total Payable (CN)" value={snapshot ? money(totals.payable) : "—"} sub={`เราต้องจ่ายสุทธิ · ${fmtNum(totals.payableAgents)} บริษัท`} color="text-[#c9252d]" />
        <Kpi label="Total Receivable (DB)" value={snapshot ? plus(totals.receivable) : "—"} sub={`เราต้องรับสุทธิ · ${fmtNum(totals.receivableAgents)} บริษัท`} color="text-[#0d7a5f]" />
        <Kpi label="Net Balance" value={snapshot ? signed(totals.net) : "—"} sub={totals.net < 0 ? "สุทธิเราต้องจ่าย" : "สุทธิเราต้องรับ"} color={netColor(totals.net)} />
        <Kpi label="Open Documents" value={snapshot ? fmtNum(docTotals.payableDocs + docTotals.receivableDocs) : "—"} sub={`จากทั้งหมด ${fmtNum(docs.length)} ฉบับ`} color="text-slate-900" />
      </section>

      {snapshot && (
        <p className="text-xs text-slate-500">
          ที่มา: {snapshot.fileName} · นำเข้า {fmtDate(snapshot.importedAt.slice(0, 10))} ·
          <span className="text-[#b45309] font-semibold"> ยอดรวมยังปนสกุลเงิน (USD/EUR) เพราะ RAW DATA ไม่มีคอลัมน์สกุลเงิน</span>
        </p>
      )}

      {warnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs">
          <button type="button" aria-expanded={showWarnings} onClick={() => setShowWarnings((v) => !v)} className="w-full px-3 py-2 text-left font-semibold flex items-center gap-2 cursor-pointer">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            ข้อมูลในไฟล์ที่ควรตรวจ {warnings.length} จุด {showWarnings ? "(ซ่อน)" : "(แสดง)"}
          </button>
          {showWarnings && (
            <ul className="px-4 pb-3 space-y-1">
              {warnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <section className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] overflow-hidden">
        {/* Tabs + actions */}
        <div className="p-3 border-b border-slate-200 bg-[#fafbfc] flex flex-wrap items-center gap-2.5">
          <div role="tablist" className="p-0.5 bg-slate-100 rounded-lg border border-slate-200/70 inline-flex flex-wrap gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={!agent && tab === t.id}
                onClick={() => changeTab(t.id)}
                className={`px-3 py-1.5 rounded-[6px] text-xs font-semibold cursor-pointer ${
                  !agent && tab === t.id ? "bg-[#071a2f] text-white" : "text-slate-600 hover:bg-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {!agent && tab === "rows" && (
            <div role="group" aria-label="Type" className="inline-flex flex-wrap gap-1">
              {SECTIONS.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  title={x.hint}
                  aria-pressed={section === x.id}
                  onClick={() => setSection(x.id)}
                  className={`h-9 px-3 rounded-lg border text-xs font-semibold tabular-nums cursor-pointer ${
                    section === x.id ? "border-[#f56a22] bg-[#fff4ee] text-[#b4460f]" : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {x.label} {fmtNum(x.id === "all" ? matchedLines.length : matchedLines.filter((e) => e.type === x.id).length)}
                </button>
              ))}
            </div>
          )}
          {(showDocs || tab === "summary") && (
            <select
              aria-label="Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as Status);
                setPage(1);
              }}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#073766] cursor-pointer"
            >
              <option value="open">Outstanding</option>
              <option value="settled">Settled</option>
              <option value="all">All Status</option>
            </select>
          )}
          {filtered && (
            <button type="button" onClick={() => { resetFilters(); if (agent) setStatus("all"); }} className="h-9 px-3 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <X className="w-3.5 h-3.5" /> Clear Filters
            </button>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" onClick={exportExcel} disabled={!snapshot} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0d7a5f]" /> Export Excel
            </button>
            <input ref={inputRef} type="file" accept=".xlsx" className="hidden" aria-label="เลือกไฟล์ SOA" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0], false)} />
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="h-9 px-3 rounded-lg bg-[#071a2f] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer">
              <UploadCloud className="w-3.5 h-3.5" /> {busy && !preview ? "กำลังอ่านไฟล์..." : "Upload SOA File"}
            </button>
          </div>
        </div>

        {preview && file && (
          <div role="region" aria-label="ตรวจก่อนบันทึก" className="m-3 rounded-lg border border-[#c5cfd9] bg-[#f8fafc] p-4 text-[13px]">
            <p className="font-bold text-[#102238]">ตรวจก่อนบันทึก: {preview.fileName}</p>
            <table className="mt-2 tabular-nums text-xs">
              <thead>
                <tr className="text-slate-500">
                  <th className="pr-6 text-left" />
                  <th className="pr-6 text-right">ในระบบ</th>
                  <th className="text-right">ในไฟล์</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Rows", "rows"],
                    ["Payable (CN)", "payable"],
                    ["Receivable (DB)", "receivable"],
                    ["Net Balance", "net"],
                  ] as const
                ).map(([label, k]) => {
                  const f = (v: number) => (k === "rows" ? fmtNum(v) : money(v));
                  return (
                    <tr key={k}>
                      <td className="pr-6 py-0.5 text-slate-600">{label}</td>
                      <td className="pr-6 text-right">{preview.current ? f(preview.current[k]) : "—"}</td>
                      <td className="text-right font-bold">{f(preview.next[k])}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => upload(file, true)} className="h-9 px-4 rounded-lg bg-[#f56a22] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer">
                {busy ? "กำลังบันทึก..." : "บันทึกเป็นข้อมูลปัจจุบัน"}
              </button>
              <button type="button" disabled={busy} onClick={() => { setPreview(null); setFile(null); }} className="h-9 px-4 rounded-lg border border-[#c5cfd9] bg-white text-xs cursor-pointer">
                ยกเลิก
              </button>
            </div>
          </div>
        )}

        {agent && agentTotals && (
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-1">
            <button type="button" onClick={() => { setAgent(null); resetFilters(); }} className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer">
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Agent Statement</div>
              <div className="text-sm font-bold text-[#102238]">{agent}</div>
            </div>
            <div className="ml-auto flex flex-wrap gap-5 text-xs tabular-nums">
              <span>Payable <b className="text-[#c9252d]">{money(agentTotals.payable)}</b></span>
              <span>Receivable <b className={GREEN}>{plus(agentTotals.receivable)}</b></span>
              <span>Net <b className={netColor(agentTotals.net)}>{signed(agentTotals.net)}</b></span>
            </div>
          </div>
        )}

        {/* ตารางเลื่อนในกรอบ หัวตารางจึงติดด้านบนตอนเลื่อนลง (Overview มีกรอบเลื่อนของตัวเอง) */}
        <div className={onOverview ? "overflow-x-auto" : "overflow-auto max-h-[calc(100vh-180px)]"}>
          {loading ? (
            <Empty text="กำลังโหลดข้อมูล..." />
          ) : error ? (
            <Empty text={error} />
          ) : !snapshot ? (
            <Empty text="ยังไม่มีข้อมูล SOA — กด Upload SOA File แล้วเลือกไฟล์ AR & AP (.xlsx)" />
          ) : showDocs ? (
            <DocTable
              docs={pagedDocs}
              total={agent ? null : sortedDocs}
              statement={Boolean(agent)}
              kind={agent ? null : kind}
              onAgent={openStatement}
              headers={{
                agent: agentFilter(scope.map((d) => d.agent)),
                doc: textFilter("Document No.", docQ, setDocQ, "เลขเอกสาร เช่น CN6911"),
                job: textFilter("Job No.", jobQ, setJobQ, "เลขงาน เช่น SI2611"),
                month: (
                  <ColumnFilter label="Month" active={months.length > 0} onClear={() => setMonths([])}>
                    <FilterOptions
                      options={countOptions(scope.map((d) => periodLabel(d.period))).sort((a, b) => Date.parse(`1 ${b.key}`) - Date.parse(`1 ${a.key}`))}
                      selected={months}
                      onToggle={(k) => {
                        setMonths((p) => toggle(p, k));
                        setPage(1);
                      }}
                    />
                  </ColumnFilter>
                ),
              }}
            />
          ) : tab === "overview" ? (
            <SoaOverview
              year={curYear}
              years={years}
              onYear={setYear}
              all={matrix.all}
              agents={overviewAgents}
              sort={sort}
              onSort={setSort}
              onAgent={openStatement}
              agentHeader={agentFilter(matrix.agents.map((a) => a.agent))}
            />
          ) : tab === "rows" ? (
            <Table
              head={[
                "#",
                agentFilter(lines.map((e) => e.agent)),
                textFilter("DB/CR No", docQ, setDocQ, "เลขเอกสาร เช่น CN6911"),
                textFilter("Job No.", jobQ, setJobQ, "เลขงาน เช่น SI2611"),
                <ColumnFilter key="month" label="Month" active={months.length > 0} onClear={() => setMonths([])}>
                  <FilterOptions
                    options={countOptions(lines.map((e) => e.monthLabel)).sort((a, b) => Date.parse(`1 ${b.key}`) - Date.parse(`1 ${a.key}`))}
                    selected={months}
                    onToggle={(k) => setMonths((p) => toggle(p, k))}
                  />
                </ColumnFilter>,
                "Amount",
                "Type",
                "UN",
                "Paid Date",
              ]}
              right={[5]}
              empty={shownLines.length === 0}
            >
              {shownLines.map((e, i) => (
                <tr key={i} className="hover:bg-slate-50">
                  <Td><span className="text-slate-400">{i + 1}</span></Td>
                  <Td><AgentLink name={e.agent} onClick={openStatement} /></Td>
                  <Td><span className="font-mono font-semibold">{e.docNo}</span></Td>
                  <Td><span className="font-mono">{e.jobNo}</span></Td>
                  <Td>{e.monthLabel}</Td>
                  <Td right><b className={e.type === "PAID" ? "text-slate-700" : e.type === "CN" ? "text-[#c9252d]" : GREEN}>{e.type === "DB" ? plus(e.amount) : money(e.amount)}</b></Td>
                  <Td><KindBadge kind={e.type} /></Td>
                  <Td>{e.unpaid ? <span className="font-bold text-amber-700">UN</span> : ""}</Td>
                  <Td>{dates(e.paidDate)}</Td>
                </tr>
              ))}
              {(["CN", "DB", "PAID"] as const).map((k) => {
                const list = shownLines.filter((e) => e.type === k);
                if (list.length === 0) return null;
                const sum = list.reduce((s, e) => s + e.amount, 0);
                return (
                  <tr key={`total-${k}`} className="bg-slate-50 font-bold">
                    <Td>{""}</Td>
                    <Td>Total {k === "DB" ? "DN" : k}</Td>
                    <Td>{""}</Td>
                    <Td>{""}</Td>
                    <Td><span className="font-normal text-slate-500">{fmtNum(list.length)} แถว</span></Td>
                    <Td right><span className={k === "CN" ? "text-[#c9252d]" : k === "DB" ? GREEN : "text-slate-700"}>{k === "DB" ? plus(sum) : money(sum)}</span></Td>
                    <Td><KindBadge kind={k} /></Td>
                    <Td>{""}</Td>
                    <Td>{""}</Td>
                  </tr>
                );
              })}
            </Table>
          ) : tab === "summary" ? (
            <Table head={[agentFilter(byAgent.map((r) => r.agent)), "Payable (CN)", "Receivable (DB)", "Net Balance", "Documents", "Oldest Month"]} right={[1, 2, 3, 4]} empty={sortedAgents.length === 0}>
              {sortedAgents.map((r) => (
                <tr key={r.agent} className="hover:bg-slate-50">
                  <Td><AgentLink name={r.agent} onClick={openStatement} /></Td>
                  <Td right>{r.payable ? money(r.payable) : "—"}</Td>
                  <Td right>{r.receivable ? <span className={GREEN}>{plus(r.receivable)}</span> : "—"}</Td>
                  <Td right><b className={netColor(r.net)}>{signed(r.net)}</b></Td>
                  <Td right>{fmtNum(r.openDocs)} <span className="text-slate-400">/ {fmtNum(r.totalDocs)}</span></Td>
                  <Td>{periodLabel(r.oldest)}</Td>
                </tr>
              ))}
              {sortedAgents.length > 0 && (() => {
                const sum = (f: (r: (typeof sortedAgents)[number]) => number) => sortedAgents.reduce((s, r) => s + f(r), 0);
                const net = sum((r) => r.net);
                return (
                  <tr className="bg-slate-50 font-bold">
                    <Td>Total · {fmtNum(sortedAgents.length)} บริษัท</Td>
                    <Td right><span className="text-[#c9252d]">{money(sum((r) => r.payable))}</span></Td>
                    <Td right><span className={GREEN}>{plus(sum((r) => r.receivable))}</span></Td>
                    <Td right><span className={netColor(net)}>{signed(net)}</span></Td>
                    <Td right>{fmtNum(sum((r) => r.openDocs))} <span className="text-slate-400 font-normal">/ {fmtNum(sum((r) => r.totalDocs))}</span></Td>
                    <Td>{""}</Td>
                  </tr>
                );
              })()}
            </Table>
          ) : tab === "aging" ? (
            <Table head={[agentFilter(docs.filter((d) => d.open).map((d) => d.agent)), "Type", ...AGING, "Total"]} right={[2, 3, 4, 5, 6]} empty={sortedAging.length === 0}>
              {sortedAging.map((r) => (
                <tr key={`${r.agent}|${r.kind}`} className="hover:bg-slate-50">
                  <Td><AgentLink name={r.agent} onClick={openStatement} /></Td>
                  <Td><KindBadge kind={r.kind} /></Td>
                  {r.buckets.map((v, i) => (
                    <Td key={AGING[i]} right>{v ? (r.kind === "DB" ? <span className={GREEN}>{plus(v)}</span> : money(v)) : "—"}</Td>
                  ))}
                  <Td right><b className={r.kind === "DB" ? GREEN : ""}>{r.kind === "DB" ? plus(r.total) : money(r.total)}</b></Td>
                </tr>
              ))}
              {(["CN", "DB"] as const).map((k) => {
                const list = aging.filter((r) => r.kind === k);
                return list.length === 0 ? null : (
                  <tr key={k} className="bg-slate-50 font-bold">
                    <Td>Total {k === "CN" ? "CN · ต้องจ่าย" : "DN · ต้องรับ"}</Td>
                    <Td><KindBadge kind={k} /></Td>
                    {AGING.map((l, i) => (
                      <Td key={l} right><span className={k === "DB" ? GREEN : "text-[#c9252d]"}>{(k === "DB" ? plus : money)(list.reduce((s, r) => s + r.buckets[i], 0))}</span></Td>
                    ))}
                    <Td right><span className={k === "DB" ? GREEN : "text-[#c9252d]"}>{(k === "DB" ? plus : money)(list.reduce((s, r) => s + r.total, 0))}</span></Td>
                  </tr>
                );
              })}
            </Table>
          ) : (
            <Table head={["Job No.", "Agent", "Consignee", "ETD", "ETA", "Amount", "Currency", "Sale Name", "Term"]} right={[5]} empty={shownForecast.length === 0}>
              {shownForecast.map((f, i) => (
                <tr key={`${f.jobNo}-${i}`} className="hover:bg-slate-50">
                  <Td><span className="font-mono font-semibold">{f.jobNo}</span></Td>
                  <Td>{f.agent}</Td>
                  <Td>{f.consignee}</Td>
                  <Td>{dates(f.etd)}</Td>
                  <Td>{dates(f.eta)}</Td>
                  <Td right><b className={f.amount < 0 ? "text-[#0d7a5f]" : ""}>{money(Math.abs(f.amount))}</b>{f.amount < 0 && <span className="ml-1 text-[10.5px] text-[#0d7a5f]">รับ</span>}</Td>
                  <Td>{f.currency}</Td>
                  <Td>{f.sale}</Td>
                  <Td>{f.term}</Td>
                </tr>
              ))}
              {Array.from(new Set(shownForecast.map((f) => f.currency || "—"))).sort().map((cur) => {
                const list = shownForecast.filter((f) => (f.currency || "—") === cur);
                const pay = list.reduce((s, f) => s + (f.amount > 0 ? f.amount : 0), 0);
                const get = list.reduce((s, f) => s + (f.amount < 0 ? -f.amount : 0), 0);
                return (
                  <tr key={`total-${cur}`} className="bg-slate-50 font-bold">
                    <Td>Total {cur}</Td>
                    <Td><span className="font-normal text-slate-500">{fmtNum(list.length)} งาน</span></Td>
                    <Td>{""}</Td>
                    <Td>{""}</Td>
                    <Td>{""}</Td>
                    <Td right>
                      {pay > 0 && <div>{money(pay)} <span className="text-[10.5px] font-normal text-slate-500">จ่าย</span></div>}
                      {get > 0 && <div className={GREEN}>{plus(get)} <span className="text-[10.5px] font-normal">รับ</span></div>}
                    </Td>
                    <Td>{cur}</Td>
                    <Td>{""}</Td>
                    <Td>{""}</Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </div>

        {!agent && tab === "rows" && snapshot && (
          <p className="px-4 py-3 border-t border-slate-200 text-xs text-slate-600">
            แสดง {fmtNum(shownLines.length)} จาก {fmtNum(lines.length)} แถว · CN = เราเป็นหนี้เขา · DB = ลูกค้าค้างชำระเรา · PAID = จ่ายหนี้แล้ว · UN = ยังไม่ชำระ
          </p>
        )}

        {showDocs && snapshot && (
          <div className="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              {fmtNum(filteredDocs.length)} ฉบับ · Balance รวม{" "}
              <b className="text-slate-900 tabular-nums">
                {agent
                  ? signed(filteredDocs.reduce((s, d) => s + (d.kind === "DB" ? d.balance : -d.balance), 0))
                  : (kind === "DB" ? plus : money)(filteredDocs.reduce((s, d) => s + d.balance, 0))}
              </b>
            </span>
            {!agent && (
              <span className="flex items-center gap-1.5">
                <button type="button" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)} className="h-8 px-3 rounded-md border border-slate-200 disabled:opacity-40 cursor-pointer">ก่อนหน้า</button>
                <span className="tabular-nums">{curPage} / {totalPages}</span>
                <button type="button" disabled={curPage >= totalPages} onClick={() => setPage(curPage + 1)} className="h-8 px-3 rounded-md border border-slate-200 disabled:opacity-40 cursor-pointer">ถัดไป</button>
              </span>
            )}
          </div>
        )}
        {!agent && tab === "aging" && <p className="px-4 py-2.5 border-t border-slate-200 text-[11.5px] text-slate-500">อายุหนี้นับตามเดือนของเอกสารเทียบกับเดือนปัจจุบัน เพราะไฟล์ไม่มีวันที่เอกสาร</p>}
        {!agent && tab === "forecast" && <p className="px-4 py-2.5 border-t border-slate-200 text-[11.5px] text-slate-500">งานจากชีต FORCAST ที่ยังไม่มีเลข CN/DN และยังไม่อยู่ใน RAW DATA จึงยังไม่รวมในยอดด้านบน</p>}
      </section>
    </div>
  );
}

function DocTable({
  docs,
  total,
  statement,
  kind,
  headers,
  onAgent,
}: {
  docs: SoaDocument[];
  /** ทุกแถวหลังกรอง (ไม่แบ่งหน้า) สำหรับแถว Total — null = ไม่แสดง */
  total: SoaDocument[] | null;
  statement: boolean;
  kind: "CN" | "DB" | null;
  headers: { agent: React.ReactNode; doc: React.ReactNode; job: React.ReactNode; month: React.ReactNode };
  onAgent: (name: string) => void;
}) {
  const settled = kind === "DB" ? "Received" : kind === "CN" ? "Paid" : "Settled";
  const head: React.ReactNode[] = [
    statement ? "Type" : headers.agent,
    headers.doc,
    headers.job,
    headers.month,
    "Amount",
    settled,
    "Balance",
    ...(statement ? ["Running Balance"] : []),
    `${settled} Date`,
    "Status",
  ];
  let running = 0;
  return (
    <Table head={head} right={statement ? [4, 5, 6, 7] : [4, 5, 6]} empty={docs.length === 0}>
      {docs.map((d) => {
        // ยอดสะสม: บวก = เราต้องรับ, ลบ = เราต้องจ่าย
        running += d.kind === "DB" ? d.balance : -d.balance;
        return (
          <tr key={d.key} className="hover:bg-slate-50">
            <Td>{statement ? <KindBadge kind={d.kind} /> : <AgentLink name={d.agent} onClick={onAgent} />}</Td>
            <Td><span className="font-mono font-semibold">{d.docNo}</span></Td>
            <Td><span className="font-mono">{d.jobNo}</span></Td>
            <Td>{periodLabel(d.period)}</Td>
            <Td right><span className={d.kind === "DB" ? GREEN : ""}>{d.kind === "DB" ? plus(d.amount) : money(d.amount)}</span> <span className="text-[10.5px] text-slate-400">{d.currency}</span></Td>
            <Td right>{d.paid ? money(d.paid) : "—"}</Td>
            <Td right><b className={d.kind === "DB" && d.open ? GREEN : ""}>{d.open ? (d.kind === "DB" ? plus(d.balance) : money(d.balance)) : "—"}</b></Td>
            {statement && <Td right><span className={netColor(running)}>{signed(Math.round(running * 100) / 100)}</span></Td>}
            <Td>{dates(d.paidDate)}</Td>
            <Td>
              <span className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${d.open ? "bg-amber-50 text-amber-800 border-amber-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"}`}>
                {d.open ? "Outstanding" : "Settled"}
              </span>
            </Td>
          </tr>
        );
      })}
      {total && total.length > 0 && (() => {
        const dn = kind === "DB";
        const f = dn ? plus : money;
        const tone = dn ? GREEN : "text-[#c9252d]";
        const sum = (g: (d: SoaDocument) => number) => total.reduce((s, d) => s + g(d), 0);
        return (
          <tr className="bg-slate-50 font-bold">
            <Td>Total {dn ? "DN" : "CN"} · {fmtNum(total.length)} ฉบับ</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
            <Td right><span className={tone}>{f(sum((d) => d.amount))}</span></Td>
            <Td right>{money(sum((d) => d.paid))}</Td>
            <Td right><span className={tone}>{f(sum((d) => (d.open ? d.balance : 0)))}</span></Td>
            <Td>{""}</Td>
            <Td>{""}</Td>
          </tr>
        );
      })()}
    </Table>
  );
}

function Table({ head, right, empty, children }: { head: React.ReactNode[]; right: number[]; empty: boolean; children: React.ReactNode }) {
  return (
    <table className="w-full text-left border-collapse min-w-[900px]">
      <thead className="bg-[#f4f2ee] border-b border-slate-200 text-[12px] text-slate-700">
        <tr className="whitespace-nowrap">
          {head.map((h, i) => (
            <th key={i} className={`sticky top-0 z-10 bg-[#f4f2ee] shadow-[inset_0_-1px_0_#e2e8f0] px-3 py-3 font-bold ${right.includes(i) ? "text-right" : ""}`}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 text-[12.5px] tabular-nums">
        {empty && (
          <tr>
            <td colSpan={head.length} className="py-12 text-center text-slate-500">ไม่พบรายการ</td>
          </tr>
        )}
        {children}
      </tbody>
    </table>
  );
}

function Td({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <td className={`px-3 py-2.5 ${right ? "text-right whitespace-nowrap" : ""}`}>{children}</td>;
}

function AgentLink({ name, onClick }: { name: string; onClick: (n: string) => void }) {
  return (
    <button type="button" onClick={() => onClick(name)} title="ดู Agent Statement" className="text-left font-semibold text-[#073766] hover:underline cursor-pointer">
      {name}
    </button>
  );
}

function KindBadge({ kind }: { kind: "CN" | "DB" | "PAID" }) {
  return (
    <span className={`inline-block px-1.5 py-0.5 rounded border text-[10.5px] font-bold ${kind === "CN" ? "bg-rose-50 text-rose-700 border-rose-200" : kind === "DB" ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-700 border-slate-200"}`}>
      {kind}
    </span>
  );
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="bg-white rounded-[12px] border border-slate-200/90 shadow-[0_1px_3px_rgba(0,0,0,0.05)] px-4 py-3.5">
      <div className="text-[11.5px] font-semibold text-slate-500">{label}</div>
      <div className={`mt-1 text-[22px] font-bold tabular-nums ${color}`}>{value}</div>
      <div className="text-[11.5px] text-slate-500">{sub}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-14 px-4 text-center text-sm text-slate-500">{text}</p>;
}
