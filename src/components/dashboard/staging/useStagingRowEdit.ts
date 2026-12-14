/**
 * แก้ไข / ลบ / เพิ่มแถวในตาราง Staging งาน (แก้ในหน่วยความจำเท่านั้น ยังไม่บันทึกลงฐานข้อมูล)
 * - เปลี่ยนเลขงาน → จับคู่กับงานเดิมใหม่ (update / new / ambiguous)
 * - ทุกครั้งที่จำนวนแถวเปลี่ยน อัปเดตสรุปจำนวนงานใหม่/อัปเดตให้ตรง
 */
import { useState } from "react";
import { AMBIGUOUS_NOTE, resolveByKeys, type JobIndex } from "@/domain/jobs/job-match";
import { todayBangkok } from "@/domain/time";
import type { StagingRecord, UploadSummary } from "./types";

interface StagingRowEditDeps {
  stagingData: StagingRecord[] | null;
  setStagingData: (rows: StagingRecord[] | null) => void;
  uploadSummary: UploadSummary | null;
  setUploadSummary: (s: UploadSummary | null) => void;
  jobIndex: JobIndex;
  setCurrentPage: (page: number) => void;
  showToast: (msg: string) => void;
}

export function useStagingRowEdit({
  stagingData,
  setStagingData,
  uploadSummary,
  setUploadSummary,
  jobIndex,
  setCurrentPage,
  showToast,
}: StagingRowEditDeps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<StagingRecord>>({});

  const handleStartEdit = (record: StagingRecord) => {
    setEditingId(record.id);
    setEditForm({ ...record });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditForm({});
  };

  const handleSaveEdit = (id: string) => {
    if (!stagingData) return;
    const cleanJobNo = (editForm.jobNo || "").trim().toUpperCase();
    if (!cleanJobNo) {
      showToast("กรุณาระบุเลข Job No ก่อนบันทึก");
      return;
    }
    const rematch = resolveByKeys(jobIndex, cleanJobNo, undefined, editForm);
    const existsInMaster = Boolean(rematch.job) || rematch.ambiguous;
    const updated = stagingData.map((r) => {
      if (r.id !== id) return r;
      // เลขงานไม่เปลี่ยน = คงแถวเป้าหมายเดิม
      const sameNo = cleanJobNo === r.jobNo;
      const merged: StagingRecord = {
        ...r,
        ...editForm,
        jobNo: cleanJobNo,
        targetId: sameNo ? r.targetId : rematch.job?.id,
        isAmbiguous: sameNo ? r.isAmbiguous : rematch.ambiguous,
        actionType: existsInMaster ? "update" : "new",
        customer:
          (editForm.customer || "").trim() ||
          (existsInMaster
            ? rematch.job?.customer || "—"
            : "ลูกค้าใหม่"),
        validationStatus: !sameNo && rematch.ambiguous ? "warning" : "valid",
        validationNote: (sameNo ? r.isAmbiguous : rematch.ambiguous) ? AMBIGUOUS_NOTE : undefined,
      };
      return merged;
    });

    setStagingData(updated);
    setEditingId(null);
    setEditForm({});

    if (uploadSummary) {
      const newCount = updated.filter((r) => r.actionType === "new").length;
      const updateCount = updated.filter(
        (r) => r.actionType === "update"
      ).length;
      setUploadSummary({
        ...uploadSummary,
        rows: updated.length,
        newJobs: newCount,
        updatedJobs: updateCount,
      });
    }

    showToast(`บันทึกการแก้ไข Job: ${cleanJobNo} ในตารางเรียบร้อย`);
  };

  const handleDeleteRow = (id: string) => {
    if (!stagingData) return;
    const target = stagingData.find((r) => r.id === id);
    const updated = stagingData.filter((r) => r.id !== id);
    setStagingData(updated);
    if (editingId === id) {
      setEditingId(null);
      setEditForm({});
    }
    if (uploadSummary) {
      const newCount = updated.filter((r) => r.actionType === "new").length;
      const updateCount = updated.filter(
        (r) => r.actionType === "update"
      ).length;
      setUploadSummary({
        ...uploadSummary,
        rows: updated.length,
        newJobs: newCount,
        updatedJobs: updateCount,
      });
    }
    showToast(`ลบ Job ${target?.jobNo || ""} ออกจากตาราง Staging เรียบร้อย`);
  };

  const handleAddNewRow = () => {
    const newId = `manual-${Date.now()}`;
    const newRecord: StagingRecord = {
      id: newId,
      actionType: "new",
      jobNo: "",
      customer: "",
      fileType: uploadSummary?.fileType?.includes("ใบขน") ? "customs" : "fwd",
      status: "In Progress",
      customsStatus: "0109",
      etd: todayBangkok(),
      validationStatus: "warning",
      validationNote: "ระบุ Job No",
    };
    const updated = [newRecord, ...(stagingData || [])];
    setStagingData(updated);
    setEditingId(newId);
    setEditForm({ ...newRecord });
    setCurrentPage(1);
    if (uploadSummary) {
      setUploadSummary({
        ...uploadSummary,
        rows: updated.length,
        newJobs: updated.filter((r) => r.actionType === "new").length,
        updatedJobs: updated.filter((r) => r.actionType === "update").length,
      });
    }
    showToast("เพิ่มแถวว่างใหม่แล้ว กรอกข้อมูลและกดบันทึกเพื่อบรรจุลงตาราง");
  };

  return {
    editingId,
    editForm,
    setEditForm,
    handleStartEdit,
    handleCancelEdit,
    handleSaveEdit,
    handleDeleteRow,
    handleAddNewRow,
  };
}
