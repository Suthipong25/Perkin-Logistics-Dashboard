"use client";

import React from "react";
import { fmtDate } from "@/lib/dashboard-helpers";

/** เที่ยวรถที่มีในระบบแต่ไม่อยู่ในไฟล์ที่อัปโหลด (จาก /api/uploads → missingTrips) */
export interface MissingTrip {
  tripNo: string;
  jobNo: string | null;
  customer: string;
  status: string;
  deliverDate: string | null;
  hint: string;
}

/** แจ้งเตือนเที่ยวรถที่หายไปจากไฟล์ — แสดงอย่างเดียว ระบบไม่ลบหรือแก้เที่ยวเหล่านี้ */
export function MissingTripsPanel({ trips }: { trips: MissingTrip[] }) {
  if (trips.length === 0) return null;
  return (
    <section
      className="bg-amber-50 border border-amber-200 rounded-xl p-4 shadow-xs"
      aria-label="เที่ยวรถในระบบที่ไม่อยู่ในไฟล์"
    >
      <h3 className="text-[14px] font-bold text-amber-900">
        ⚠ เที่ยวรถในระบบที่ไม่อยู่ในไฟล์นี้ {trips.length} เที่ยว
      </h3>
      <p className="text-[12px] text-amber-800 mt-1">
        ตรวจเฉพาะเดือนที่ไฟล์ครอบคลุม และไม่นับเที่ยวที่ยกเลิกแล้ว — ระบบไม่ลบหรือแก้เที่ยวเหล่านี้อัตโนมัติ
        กรุณาตรวจกับระบบ FWD แล้วแก้สถานะเองถ้าจำเป็น
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-[12px] border-collapse min-w-[760px]">
          <thead className="text-amber-900/80">
            <tr className="border-b border-amber-200">
              <th className="py-1.5 pr-3 font-semibold">เลขเที่ยวรถ</th>
              <th className="py-1.5 pr-3 font-semibold">Job No</th>
              <th className="py-1.5 pr-3 font-semibold">ลูกค้า</th>
              <th className="py-1.5 pr-3 font-semibold">สถานะในระบบ</th>
              <th className="py-1.5 pr-3 font-semibold">วันส่งมอบ</th>
              <th className="py-1.5 font-semibold">ข้อสังเกต</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-amber-100 text-slate-800 tabular-nums">
            {trips.map((t) => (
              <tr key={t.tripNo}>
                <td className="py-1.5 pr-3 font-mono font-semibold">{t.tripNo}</td>
                <td className="py-1.5 pr-3 font-mono">{t.jobNo || "—"}</td>
                <td className="py-1.5 pr-3 max-w-[220px] truncate" title={t.customer}>
                  {t.customer || "—"}
                </td>
                <td className="py-1.5 pr-3">{t.status || "—"}</td>
                <td className="py-1.5 pr-3">{t.deliverDate ? fmtDate(t.deliverDate) : "—"}</td>
                <td className="py-1.5 text-amber-900">{t.hint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
