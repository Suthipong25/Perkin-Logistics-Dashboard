"use client";

import { useEffect, useMemo, useState } from "react";
import { JobRecord } from "@/types/dashboard";
import { SERVICES } from "@/lib/dashboard-helpers";
import {
  buildCompletedLog,
  completedDateOf,
  CompletedInfo,
  isShipmentJob,
  StageLogItem,
  todayBangkok,
} from "@/lib/completion";
import type { DayStat } from "./DailyComplete";

/**
 * ลายเซ็นของสถานะงานทั้งหมด (id + สถานะ) — log สถานะเปลี่ยนก็ต่อเมื่อสถานะงานเปลี่ยน
 * จึงใช้ตัวนี้ตัดสินว่าต้องดึง stage log ใหม่หรือไม่ (array jobs สร้างใหม่ทุกครั้งที่หน้า mount ใช้เทียบไม่ได้)
 */
export function jobsStatusSignature(jobs: readonly JobRecord[]): string {
  let h = 0;
  for (const j of jobs) {
    const s = `${j.id ?? j.jobNo}\u0000${j.statusRaw}\u0000${j.statusDetail}\n`;
    for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  }
  return `${jobs.length}:${h}`;
}

/**
 * cache ระดับ module: หน้าภาพรวมกับทะเบียนชิปเมนต์ใช้ผลเดียวกัน และสลับหน้าไปมาไม่ต้องดึงซ้ำ
 * ดึงใหม่เมื่อสถานะงานเปลี่ยน (แก้งาน / อัปโหลด / ซิงก์) — ดึงไม่สำเร็จจะไม่เก็บ เพื่อให้ครั้งหน้าลองใหม่
 */
let stageLogCache: { sig: string; promise: Promise<StageLogItem[]>; value?: StageLogItem[] } | null = null;

export function loadStageLog(sig: string): Promise<StageLogItem[]> {
  if (stageLogCache?.sig === sig) return stageLogCache.promise;
  const entry: NonNullable<typeof stageLogCache> = {
    sig,
    promise: fetch("/api/stage-log", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        const entries: StageLogItem[] = Array.isArray(d?.entries) ? d.entries : [];
        entry.value = entries;
        return entries;
      }),
  };
  entry.promise.catch(() => {
    if (stageLogCache === entry) stageLogCache = null;
  });
  stageLogCache = entry;
  return entry.promise;
}

/** สำหรับ test */
export function resetStageLogCache() {
  stageLogCache = null;
}

/**
 * id งาน → วันที่ปิดงาน (เฉพาะงาน Shipment ที่สถานะ Completed) + วันนี้ (เวลาไทย)
 * ใช้ร่วมกันระหว่างหน้าภาพรวมและทะเบียนชิปเมนต์ (stage log มาจาก cache ด้านบน)
 */
export function useCompletedMap(jobs: JobRecord[]) {
  const sig = useMemo(() => jobsStatusSignature(jobs), [jobs]);
  // มีผลใน cache แล้ว → ใช้ทันที ไม่ต้องรอ effect (ไม่กระพริบตอนสลับหน้า)
  const [stageLog, setStageLog] = useState<StageLogItem[]>(() =>
    stageLogCache?.sig === sig && stageLogCache.value ? stageLogCache.value : [],
  );
  const [today, setToday] = useState(() => todayBangkok());

  useEffect(() => {
    let active = true;
    setToday(todayBangkok());
    loadStageLog(sig)
      .then((entries) => {
        if (active) setStageLog((prev) => (prev === entries ? prev : entries));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sig]);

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

  return { completedMap, today, stageLog };
}

const SERVICE_CODE = new Map<string, string>(SERVICES.map((s) => [s.key.toUpperCase(), s.code]));

/** สรุปจำนวนงานที่ปิดรายวัน (YYYY-MM-DD → DayStat); include ใช้กรองเพิ่ม เช่น บริการ / ลูกค้า / CS */
export function buildDayStats(
  jobs: JobRecord[],
  completedMap: Map<string, CompletedInfo>,
  include?: (j: JobRecord) => boolean
): Map<string, DayStat> {
  const out = new Map<string, DayStat>();
  for (const j of jobs) {
    const info = completedMap.get(String(j.id || ""));
    if (!info) continue;
    if (include && !include(j)) continue;
    const st = out.get(info.date) ?? { total: 0, byService: {}, estimated: 0 };
    st.total += 1;
    if (info.estimated) st.estimated += 1;
    const code = SERVICE_CODE.get((j.service || "").toUpperCase()) || j.service || "อื่นๆ";
    st.byService[code] = (st.byService[code] || 0) + 1;
    out.set(info.date, st);
  }
  return out;
}
