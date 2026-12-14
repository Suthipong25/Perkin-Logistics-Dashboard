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
 * id งาน → วันที่ปิดงาน (เฉพาะงาน Shipment ที่สถานะ Completed) + วันนี้ (เวลาไทย)
 * ดึง stage log ใหม่ทุกครั้งที่ jobs เปลี่ยน — ใช้ร่วมกันระหว่างหน้าภาพรวมและทะเบียนชิปเมนต์
 */
export function useCompletedMap(jobs: JobRecord[]) {
  const [stageLog, setStageLog] = useState<StageLogItem[]>([]);
  const [today, setToday] = useState(() => todayBangkok());

  useEffect(() => {
    const controller = new AbortController();
    setToday(todayBangkok());
    fetch("/api/stage-log", { cache: "no-store", signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!controller.signal.aborted && Array.isArray(d?.entries)) setStageLog(d.entries);
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [jobs]);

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
