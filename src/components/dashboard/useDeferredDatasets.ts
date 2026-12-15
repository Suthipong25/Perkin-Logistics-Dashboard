"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AdvanceRecord, TransportRecord } from "@/types/dashboard";
import type { PageKey } from "@/lib/permissions";
import { datasetsNeededBy, PREFETCH_AFTER_LOAD, type DeferrableDataset } from "@/lib/page-data";

/**
 * ดึงข้อมูลชุดที่ page.tsx ไม่ได้ฝังมากับ HTML (เที่ยวรถ / เงินทดรองจ่าย)
 * - หลังหน้าแรกแสดง: ดึงชุดใน PREFETCH_AFTER_LOAD เบื้องหลัง
 * - เปิดหน้าที่ต้องใช้ชุดที่ยังไม่มี: ดึงทันที และ `waitingFor(page)` = true ระหว่างรอ
 */
export function useDeferredDatasets({
  initialDeferred,
  page,
  setTransport,
  setAdvances,
  showToast,
}: {
  initialDeferred: readonly DeferrableDataset[];
  page: PageKey;
  setTransport: (t: TransportRecord[]) => void;
  setAdvances: (a: AdvanceRecord[]) => void;
  showToast: (msg: string) => void;
}) {
  const [pending, setPending] = useState<ReadonlySet<DeferrableDataset>>(() => new Set(initialDeferred));
  const inFlight = useRef(new Set<DeferrableDataset>());
  // เก็บ callback ไว้ใน ref — ฟังก์ชันจาก parent เปลี่ยน identity ทุก render ถ้าอยู่ใน deps
  // จะทำให้ effect ยิงซ้ำ (และถ้าโหลดพลาด toast → render → ยิงซ้ำวนไม่จบ)
  const cb = useRef({ setTransport, setAdvances, showToast });
  cb.current = { setTransport, setAdvances, showToast };

  const load = useCallback(
    async (wanted: readonly DeferrableDataset[]) => {
      const keys = wanted.filter((k) => pending.has(k) && !inFlight.current.has(k));
      if (keys.length === 0) return;
      keys.forEach((k) => inFlight.current.add(k));
      try {
        const res = await fetch(`/api/dashboard?include=${keys.join(",")}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        if (Array.isArray(data.transport)) cb.current.setTransport(data.transport);
        if (Array.isArray(data.advances)) cb.current.setAdvances(data.advances);
        setPending((prev) => new Set(Array.from(prev).filter((k) => !keys.includes(k))));
      } catch (err) {
        cb.current.showToast(`โหลดข้อมูลไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        keys.forEach((k) => inFlight.current.delete(k));
      }
    },
    [pending],
  );

  // หน้าแรกแสดงแล้ว → ดึงชุดที่หน้าอื่นใช้บ่อยเบื้องหลัง
  useEffect(() => {
    void load(PREFETCH_AFTER_LOAD);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // เปิดหน้าที่ต้องใช้ชุดที่ยังไม่มี
  useEffect(() => {
    void load(datasetsNeededBy(page));
  }, [page, load]);

  /** ข้อมูลชุดนี้ถูกแทนที่จากที่อื่นแล้ว (เช่น ซิงก์ / นำเข้าไฟล์) — ไม่ต้องดึงอีก */
  const markLoaded = useCallback((keys: readonly DeferrableDataset[]) => {
    setPending((prev) => new Set(Array.from(prev).filter((k) => !keys.includes(k))));
  }, []);

  const waitingFor = (p: PageKey) => datasetsNeededBy(p).some((k) => pending.has(k));

  return { waitingFor, markLoaded };
}
