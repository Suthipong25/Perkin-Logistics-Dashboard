"use client";

import React, { useMemo } from "react";
import { JobRecord } from "@/types/dashboard";
import {
  getJobMonth,
  daysOpen,
  isOpen,
  classifyJob,
} from "@/lib/dashboard-helpers";
import { FREIGHT_ROW_PREFIX } from "@/lib/freight-parser";
import { OverviewKpiCards, SegmentStats } from "./OverviewKpiCards";

const SHIPMENT_SERVICES = [
  { key: "SEA Import", name: "SEA Import", color: "#073766" },
  { key: "SEA Export", name: "SEA Export", color: "#f56a22" },
  { key: "AIR Import", name: "AIR Import", color: "#0d7a5f" },
  { key: "AIR Export", name: "AIR Export", color: "#5288b6" },
];

/** งานที่นับในการ์ด KPI Shipment (ไม่รวม Transport และแถว Freight) — แถบรอบเดือนใช้เงื่อนไขเดียวกัน */
export const isKpiShipment = (j: JobRecord) =>
  j.service !== "Transport" && !(j.id || "").startsWith(FREIGHT_ROW_PREFIX);

interface ShipmentKpiCardsProps {
  jobs: JobRecord[];
  /** เดือนที่เลือกในตาราง (ว่าง = ทุกเดือน) */
  months: string[];
  onShowOverdue: () => void;
  /** การ์ดใบที่ 5 ต่อท้ายแถว */
  extra?: React.ReactNode;
}

/** การ์ด KPI 4 ใบแบบหน้าภาพรวม แต่นับเฉพาะ Shipment (SEA/AIR ไม่รวม Transport และ Freight) */
export function ShipmentKpiCards({ jobs, months, onShowOverdue, extra }: ShipmentKpiCardsProps) {
  const stats = useMemo(() => {
    const shipments = jobs.filter(isKpiShipment);
    const mSet = months.length > 0 ? new Set(months) : null;
    const list = mSet ? shipments.filter((j) => mSet.has(getJobMonth(j) ?? "")) : shipments;

    const shipment: SegmentStats = {
      total: list.length,
      completed: list.filter((j) => j.status === "Completed").length,
      open: list.filter((j) => isOpen(j)).length,
      booking: list.filter((j) => classifyJob(j) === "Booking").length,
      control: list.filter((j) => classifyJob(j) === "Control").length,
      waiting: list.filter((j) => classifyJob(j) === "Waiting").length,
      overdue: list.filter((j) => {
        const age = daysOpen(j);
        return isOpen(j) && age !== null && age > 0;
      }).length,
    };

    const services = SHIPMENT_SERVICES.map((s) => ({
      ...s,
      total: list.filter((j) => (j.service || "").toUpperCase() === s.key.toUpperCase()).length,
    }));

    return {
      segments: { shipment },
      total: shipment.total,
      shipmentCount: shipment.total,
      transportCount: 0,
      completed: shipment.completed,
      open: shipment.open,
      bookingCount: shipment.booking,
      controlCount: shipment.control,
      waitingCount: shipment.waiting,
      overdue: shipment.overdue ?? 0,
      totalWithTransport: shipment.total,
      services,
    };
  }, [jobs, months]);

  return (
    <OverviewKpiCards
      stats={stats}
      segmentKeys={["shipment"]}
      onNavigateJobs={() => onShowOverdue()}
      extra={extra}
    />
  );
}
