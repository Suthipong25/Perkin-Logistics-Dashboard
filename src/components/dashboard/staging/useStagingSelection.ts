/**
 * การเลือกแถวในตาราง Staging (งาน + เที่ยวรถ)
 * - แถวที่บันทึกไม่ได้ (isSelectable = false) เลือกไม่ได้ และแจ้งเหตุผลผ่าน toast
 * - ตัวอัปโหลดตั้งค่าเริ่มต้นหลังอ่านไฟล์ผ่าน setSelectedIds / setSelectedTransportIds
 */
import { useState } from "react";
import { AMBIGUOUS_NOTE } from "@/domain/jobs/job-match";
import { computeSafeSelection, isSelectable, type StagingRecord, type StagingTransportRecord } from "./types";
import { isActionableTrip } from "./apply-staging";

interface StagingSelectionDeps {
  stagingData: StagingRecord[] | null;
  stagingTransport: StagingTransportRecord[] | null;
  showToast: (msg: string) => void;
}

export function useStagingSelection({ stagingData, stagingTransport, showToast }: StagingSelectionDeps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedTransportIds, setSelectedTransportIds] = useState<Set<string>>(
    new Set()
  );

  const toggleSelectRow = (id: string) => {
    const target = stagingData?.find((r) => r.id === id);
    if (target && !isSelectable(target)) {
      if (target.isAmbiguous) {
        showToast(AMBIGUOUS_NOTE);
      } else if (
        target.actionType === "update" &&
        !target.isDateChanged &&
        !target.isCustomsChanged &&
        !target.isStatusChanged
      ) {
        showToast(
          "⚪ งานเดิมในระบบแล้ว (วันเวลาและสถานะไม่เปลี่ยน) • ข้ามเพื่อไม่ให้งานบวม"
        );
      } else if (target.isPastOrOld) {
        showToast(
          "🛡️ ล็อกงานเก่า: ข้อมูลก่อน พ.ย. 2026 เพื่อไม่ให้จำนวนงานเดิมบวม"
        );
      } else {
        showToast("⚠️ ข้อมูลไม่สมบูรณ์ (ไม่มีตู้/น้ำหนัก/BL) ข้ามเพื่อความถูกต้อง");
      }
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectSafeOnly = () => {
    if (stagingData) {
      const safe = computeSafeSelection(stagingData);
      setSelectedIds(safe);
      showToast(
        `เลือกเฉพาะงานใหม่ประจำงวดแล้ว (${safe.size} รายการ) · ป้องกันยอดเดือนเก่าบวม`
      );
    }
  };

  const handleDeselectAll = () => {
    setSelectedIds(new Set());
    showToast("ยกเลิกการเลือกทั้งหมดแล้ว");
  };

  const toggleSelectTransport = (id: string) => {
    setSelectedTransportIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectSafeTransportOnly = () => {
    if (stagingTransport) {
      const safeIds = new Set<string>();
      for (const t of stagingTransport) {
        if (isActionableTrip(t)) {
          safeIds.add(t.id);
        }
      }
      setSelectedTransportIds(safeIds);
      showToast(
        `เลือกเฉพาะเที่ยวใหม่และอัปเดตข้อมูลแล้ว (${safeIds.size} เที่ยว) • ข้ามเที่ยวเดิม`
      );
    }
  };

  const handleSelectAllTransport = () => {
    if (stagingTransport) {
      setSelectedTransportIds(new Set(stagingTransport.map((t) => t.id)));
      showToast(`เลือกเที่ยวรถทั้งหมดแล้ว (${stagingTransport.length} เที่ยว)`);
    }
  };

  const handleDeselectAllTransport = () => {
    setSelectedTransportIds(new Set());
    showToast("ยกเลิกการเลือกเที่ยวรถทั้งหมด");
  };

  return {
    selectedIds,
    setSelectedIds,
    selectedTransportIds,
    setSelectedTransportIds,
    toggleSelectRow,
    handleSelectSafeOnly,
    handleDeselectAll,
    toggleSelectTransport,
    handleSelectSafeTransportOnly,
    handleSelectAllTransport,
    handleDeselectAllTransport,
  };
}
