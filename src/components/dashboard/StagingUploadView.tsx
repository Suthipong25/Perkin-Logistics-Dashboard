"use client";

import React, { useState, useMemo } from "react";
import { JobRecord, TransportRecord } from "@/types/dashboard";
import {
  StagingRecord,
  StagingTransportRecord,
  UploadSummary,
  isSelectable,
  computeSafeSelection,
  parseCSVText,
  StagingDropzone,
  StagingJobsTable,
  StagingTransportTable,
  buildStagingRecords,
  computeChangedJobs,
  isActionableTrip,
  useStagingJobsView,
  useStagingTransportView,
  MissingTripsPanel,
  useStagingSelection,
  useStagingRowEdit,
  FreightStatusPreview,
  type FreightPdfPreview,
  type MissingTrip,
} from "./staging";
import { buildJobIndex } from "@/lib/job-match";
import type { FreightDataset, JobSummaryRow } from "@/lib/freight-parser";
import { applyJobSummaryPdfs, diffFreightStatus, isPdfFile, saveJobSummariesToLatest } from "@/lib/freight-summary-import";
import { diffTripErpStatus } from "@/lib/transport-summary";

export type { StagingRecord, StagingTransportRecord };

interface StagingUploadViewProps {
  jobs: JobRecord[];
  transport?: TransportRecord[];
  onApplyUpload: (newJobsList: JobRecord[], summaryText: string, keepPage?: boolean) => void;
  onApplyTransportUpload?: (
    newTransportList: TransportRecord[],
    summaryText: string,
    keepPage?: boolean
  ) => void;
  onSyncNow: () => void;
  showToast: (msg: string) => void;
  /** ชุดข้อมูล Freight ปัจจุบัน — ใช้กับไฟล์ JOB SUBMITTED SUMMARY (.pdf) */
  freight?: FreightDataset;
  onFreightChange?: (dataset: FreightDataset) => void;
}

export function StagingUploadView({
  jobs,
  transport = [],
  onApplyUpload,
  onApplyTransportUpload,
  onSyncNow,
  showToast,
  freight,
  onFreightChange,
}: StagingUploadViewProps) {
  const [, setUploadFile] = useState<{ name: string; size: number } | null>(
    null
  );
  const [uploadedFilesList, setUploadedFilesList] = useState<
    Array<{ name: string; size: number }>
  >([]);
  const [autoApplyOnDrop, setAutoApplyOnDrop] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(-1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [stagingData, setStagingData] = useState<StagingRecord[] | null>(null);

  // Transport Staging State
  const [stagingTransport, setStagingTransport] = useState<
    StagingTransportRecord[] | null
  >(null);
  // เที่ยวรถที่มีในระบบแต่ไม่อยู่ในไฟล์ที่อัปโหลด (แจ้งให้ตรวจ ไม่ลบอัตโนมัติ)
  const [missingTrips, setMissingTrips] = useState<MissingTrip[]>([]);

  const [uploadSummary, setUploadSummary] = useState<UploadSummary | null>(
    null
  );
  // กันการกดบันทึกซ้ำระหว่างรอ API
  const savingRef = React.useRef(false);

  // การเลือกแถว (งาน + เที่ยวรถ)
  const {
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
  } = useStagingSelection({ stagingData, stagingTransport, showToast });

  // ตัวกรอง/ค้นหา/แบ่งหน้า/ตัวนับ ของตาราง Staging (state อยู่ใน hook, ตัวอัปโหลดตั้งค่าเริ่มต้นผ่าน setter)
  const {
    previewFilter,
    setPreviewFilter,
    previewQ,
    setPreviewQ,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    countGenuineNew,
    countDateUpdates,
    countCustomsUpdates,
    countUnchanged,
    countLockedOld,
    selNewCount,
    selDateUpdateCount,
    selCustomsUpdateCount,
    countActionable,
    selUpdateCount,
    filteredStaging,
    totalPages,
    safeCurrentPage,
    pagedStaging,
  } = useStagingJobsView(stagingData, selectedIds);
  const {
    transportFilter,
    setTransportFilter,
    transportQ,
    setTransportQ,
    transportPage,
    setTransportPage,
    transportPageSize,
    setTransportPageSize,
    countNewTransport,
    countDateUpdatesTransport,
    countUnchangedTransport,
    filteredTransportStaging,
    totalTransportPages,
    safeCurrentTransportPage,
    pagedTransportStaging,
  } = useStagingTransportView(stagingTransport);

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("perkin_auto_apply_upload");
      if (saved === "true") setAutoApplyOnDrop(true);
    } catch {}
  }, []);

  // ดัชนีงานเดิม (เลขงานซ้ำได้)
  const jobIndex = useMemo(() => buildJobIndex(jobs), [jobs]);
  const jobsById = useMemo(() => new Map(jobs.map((j) => [String(j.id), j] as const)), [jobs]);

  // แก้ไข / ลบ / เพิ่มแถว Staging (ในหน่วยความจำ)
  const {
    editingId,
    editForm,
    setEditForm,
    handleStartEdit,
    handleCancelEdit,
    handleSaveEdit,
    handleDeleteRow,
    handleAddNewRow,
  } = useStagingRowEdit({
    stagingData,
    setStagingData,
    uploadSummary,
    setUploadSummary,
    jobIndex,
    setCurrentPage,
    showToast,
  });

  const handleClearAll = () => {
    setStagingData(null);
    setStagingTransport(null);
    setMissingTrips([]);
    setUploadFile(null);
    setUploadedFilesList([]);
    setUploadProgress(-1);
    setUploadSummary(null);
  };

  // PDF สรุปงาน (JOB SUBMITTED SUMMARY) ที่อ่านแล้ว รอยืนยันก่อนบันทึก — เก็บชุดข้อมูล Freight ที่จะบันทึกไว้คู่กัน
  const [freightPreview, setFreightPreview] = useState<
    (FreightPdfPreview & { summaries: Map<string, JobSummaryRow>[] }) | null
  >(null);
  const [savingFreight, setSavingFreight] = useState(false);

  /** อ่าน PDF → หางาน Freight / เที่ยวรถที่สถานะเปลี่ยน (ยังไม่บันทึก) */
  const readJobSummaryPdfs = async (pdfs: File[]) => {
    if (!freight || !onFreightChange) {
      showToast("ยังนำเข้า PDF สรุปงานจากหน้านี้ไม่ได้ (ไม่มีข้อมูล Freight)");
      return null;
    }
    const res = await applyJobSummaryPdfs(pdfs, freight.records);
    const trip = diffTripErpStatus(transport, res.truck);
    const notes = [...res.notes];
    if (res.truck.size > 0) {
      notes.push(
        transport.length === 0
          ? "เที่ยวรถ: ยังไม่มีข้อมูลตารางเดินรถในหน้านี้ (หรือไม่มีสิทธิ์) จึงไม่บันทึกสถานะเที่ยวรถ"
          : `เที่ยวรถ: บันทึกสถานะ ERP ${trip.updates.length} เที่ยว · สถานะบนหน้าจอเปลี่ยน ${trip.changes.length} เที่ยว` +
              (trip.unknown ? ` · ไม่พบในตารางเดินรถ ${trip.unknown} เที่ยว` : ""),
      );
    }
    return {
      fileNames: res.names,
      notes,
      changes: diffFreightStatus(freight.records, res.records),
      tripChanges: trip.changes,
      tripUpdates: trip.updates,
      summaries: res.summaries,
    };
  };

  /** บันทึกสถานะเที่ยวรถ (ERP) — ส่งแค่เลข TS + สถานะ ค่าอื่นของเที่ยวรถในฐานข้อมูลไม่ถูกแตะ */
  const saveTripErpStatus = async (updates: { tripNo: string; transportNo: string; erpStatus: string }[]) => {
    const resp = await fetch("/api/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "apply_transport", trips: updates }),
    });
    const res = await resp.json().catch(() => ({}));
    if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
    const msg = `บันทึกสถานะเที่ยวรถจาก ERP แล้ว ${updates.length} เที่ยว`;
    if (onApplyTransportUpload && Array.isArray(res.transport)) onApplyTransportUpload(res.transport, msg, true);
    else onSyncNow();
    return msg;
  };

  /** บันทึกสถานะ Freight และเที่ยวรถจาก PDF ลงฐานข้อมูล */
  const saveFreightPreview = async (p: NonNullable<typeof freightPreview>) => {
    if (!onFreightChange || savingRef.current) return false;
    savingRef.current = true;
    setSavingFreight(true);
    const done: string[] = [];
    try {
      if (p.summaries.length > 0) {
        // ใส่สถานะลงข้อมูลล่าสุดใน DB (ไม่ใช่ชุดที่เปิดค้างไว้) — กันงานที่คนอื่นเพิ่งนำเข้าหาย
        const saved = await saveJobSummariesToLatest(p.summaries, p.fileNames);
        if (!saved.ok) throw new Error(`Freight: ${saved.error}`);
        if (saved.dataset) onFreightChange(saved.dataset);
        done.push(`บันทึกสถานะ Freight แล้ว ${p.changes.length} งาน`);
      }
      if (p.tripUpdates.length > 0) done.push(await saveTripErpStatus(p.tripUpdates));
      showToast(done.join(" · ") || "ไม่มีสถานะที่ต้องบันทึก");
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast([...done, `บันทึกสถานะไม่สำเร็จ: ${msg}`].join(" · "));
      return false;
    } finally {
      savingRef.current = false;
      setSavingFreight(false);
    }
  };

  const handleConfirmFreight = async () => {
    if (freightPreview && (await saveFreightPreview(freightPreview))) setFreightPreview(null);
  };

  // Upload handler — PDF สรุปงานอ่านบนเบราว์เซอร์ ที่เหลือส่งเข้า /api/uploads ตามเดิม
  const handleNativeFilesUpload = async (dropped: File[]) => {
    if (!dropped || dropped.length === 0) return;
    const pdfs = dropped.filter(isPdfFile);
    const files = dropped.filter((f) => !isPdfFile(f));
    setFreightPreview(null);

    if (pdfs.length > 0) {
      setUploadedFilesList(dropped.map((f) => ({ name: f.name, size: f.size })));
      setIsProcessing(true);
      setUploadProgress(1);
      try {
        const preview = await readJobSummaryPdfs(pdfs);
        if (preview && preview.fileNames.length === 0) {
          showToast(preview.notes.join(" · "));
        } else if (preview && autoApplyOnDrop) {
          await saveFreightPreview(preview);
        } else if (preview) {
          setFreightPreview(preview);
          showToast(
            `อ่าน PDF สำเร็จ · สถานะเปลี่ยน Freight ${preview.changes.length} งาน / เที่ยวรถ ${preview.tripChanges.length} เที่ยว · ตรวจสอบแล้วกดบันทึก`,
          );
        }
      } catch (err) {
        showToast(`อ่าน PDF ไม่สำเร็จ: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (files.length === 0) {
        setIsProcessing(false);
        setUploadProgress(4);
        return;
      }
    }

    setUploadedFilesList(dropped.map((f) => ({ name: f.name, size: f.size })));
    setUploadFile({
      name: files.length === 1 ? files[0].name : `${files.length} ไฟล์`,
      size: files.reduce((acc, f) => acc + f.size, 0),
    });
    setIsProcessing(true);
    setUploadProgress(0);
    setStagingData(null);
    setStagingTransport(null);
    setMissingTrips([]);
    setUploadSummary(null);

    setUploadProgress(1);

    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }
      if (autoApplyOnDrop) {
        formData.append("autoApply", "true");
      }

      setUploadProgress(2);
      const resp = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });

      setUploadProgress(3);
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `ไม่สามารถอ่านไฟล์ได้ (HTTP ${resp.status})`);
      }

      if (data.autoApplied) {
        setUploadProgress(4);
        setIsProcessing(false);
        const msg =
          data.message || `⚡ ซิงก์อัตโนมัติสำเร็จ ${files.length} ไฟล์!`;
        const stale: MissingTrip[] = Array.isArray(data.missingTrips) ? data.missingTrips : [];
        const hasJobsApplied = Array.isArray(data.jobs) && data.jobs.length > 0;
        const hasTransportApplied =
          Array.isArray(data.transport) && data.transport.length > 0 && Boolean(onApplyTransportUpload);
        // คงอยู่หน้าเดิมถ้ามีแผงเตือน missingTrips เพื่อให้ผู้ใช้เห็นก่อนเปลี่ยนหน้า
        const keepOnUpload = stale.length > 0;
        if (hasJobsApplied) {
          onApplyUpload(data.jobs, msg, keepOnUpload || hasTransportApplied);
        }
        if (hasTransportApplied && onApplyTransportUpload) {
          onApplyTransportUpload(data.transport, msg, keepOnUpload);
        }
        showToast(stale.length > 0 ? `${msg} • ⚠ มีเที่ยวรถในระบบที่ไม่อยู่ในไฟล์ ${stale.length} เที่ยว` : msg);
        handleClearAll();
        // คงแผงเตือนเที่ยวรถที่หายไปไว้ให้ตรวจ แม้บันทึกอัตโนมัติแล้ว
        setMissingTrips(stale);
        return;
      }

      setUploadProgress(4);
      setIsProcessing(false);

      setMissingTrips(Array.isArray(data.missingTrips) ? data.missingTrips : []);

      let parsedTransports: StagingTransportRecord[] = [];
      if (Array.isArray(data.transportTrips) && data.transportTrips.length > 0) {
        parsedTransports = data.transportTrips;
        setStagingTransport(parsedTransports);

        const actionableTransIds = new Set<string>();
        for (const t of parsedTransports) {
          if (isActionableTrip(t)) {
            actionableTransIds.add(t.id);
          }
        }
        setSelectedTransportIds(actionableTransIds);

        const countNewT = parsedTransports.filter(
          (t) => t.isNew || t.actionType === "new"
        ).length;
        const countUpdateT = parsedTransports.filter(
          (t) =>
            (!t.isNew || t.actionType === "update") &&
            (t.isDateChanged || t.isDriverChanged || t.isPlateChanged)
        ).length;
        setTransportFilter(
          countNewT > 0 ? "new" : countUpdateT > 0 ? "date_updates" : "all"
        );
        setTransportPage(1);
      }

      const rows: any[] = Array.isArray(data.rows) ? data.rows : [];
      let parsedJobs: StagingRecord[] = [];

      if (rows.length > 0) {
        const isCustomsDetected =
          data.files?.some((f: any) => f.fileType === "customs") ||
          data.fileType === "customs";

        parsedJobs = buildStagingRecords(rows, { jobIndex, jobsById, isCustomsDetected });

        setStagingData(parsedJobs);
        const safe = computeSafeSelection(parsedJobs);
        setSelectedIds(safe);

        const countNewJ = parsedJobs.filter(
          (r) => r.isGenuineNew && r.actionType === "new"
        ).length;
        const countCustomsJ = parsedJobs.filter(
          (r) => r.actionType === "update" && r.isCustomsChanged
        ).length;
        const countDateJ = parsedJobs.filter(
          (r) =>
            r.actionType === "update" &&
            (r.isDateChanged || r.isStatusChanged)
        ).length;

        if (countNewJ > 0) setPreviewFilter("new");
        else if (countCustomsJ > 0) setPreviewFilter("customs_updates");
        else if (countDateJ > 0) setPreviewFilter("date_updates");
        else setPreviewFilter("all");
        setCurrentPage(1);
      }

      const totalNewCount =
        parsedJobs.filter((p) => p.actionType === "new").length +
        parsedTransports.filter((t) => t.isNew || t.actionType === "new").length;
      const totalUpdateCount =
        parsedJobs.filter((p) => p.actionType === "update").length +
        parsedTransports.filter((t) => !t.isNew).length;

      setUploadSummary({
        fileName:
          files.length === 1
            ? files[0].name
            : `นำเข้าพร้อมกัน ${files.length} ไฟล์`,
        fileType:
          files.length === 1
            ? data.fileTypeLabel ||
              (parsedTransports.length > 0
                ? "รายงานการจองรถขนส่ง"
                : "รายงานการขนส่ง FWD")
            : `ชุดรายงานแบบผสม (${files.length} ไฟล์)`,
        rows: (parsedJobs.length || 0) + (parsedTransports.length || 0),
        newJobs: totalNewCount,
        updatedJobs: totalUpdateCount,
      });

      const totalActionable =
        (parsedJobs.filter((r) => isSelectable(r)).length || 0) +
        (parsedTransports.filter(
          (t) =>
            t.isNew || t.isDateChanged || t.isDriverChanged || t.isPlateChanged
        ).length || 0);

      const ambiguousCount = parsedJobs.filter((r) => r.isAmbiguous).length;

      if (ambiguousCount > 0) {
        showToast(`มี ${ambiguousCount} งานที่เลขซ้ำและระบุแถวไม่ได้ ระบบจะข้าม กรุณาแก้จากหน้ารายละเอียดงาน`);
      } else if (
        totalActionable > 0 ||
        parsedJobs.length + parsedTransports.length > 0
      ) {
        showToast(
          `อ่านไฟล์สำเร็จ ${files.length} ไฟล์ (${totalActionable} รายการที่พร้อมอัปเดต) · ตรวจสอบและกดซิงก์ทั้งหมดได้ทันที`
        );
      } else {
        showToast(`ไม่พบข้อมูลที่ตรงกับเงื่อนไขในไฟล์ที่อัปโหลด`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Upload error:", err);
      setIsProcessing(false);
      setUploadProgress(-1);

      if (files.length === 1 && files[0].name.toLowerCase().endsWith(".csv")) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const content = e.target?.result as string;
          if (content) {
            const parsed = parseCSVText(content, files[0].name, jobIndex);
            setStagingData(parsed);
            const safe = computeSafeSelection(parsed);
            setSelectedIds(safe);
            setUploadSummary({
              fileName: files[0].name,
              fileType: "CSV",
              rows: parsed.length,
              newJobs: parsed.filter((r) => r.actionType === "new").length,
              updatedJobs: parsed.filter((r) => r.actionType === "update")
                .length,
            });
            showToast(`อ่านไฟล์ CSV สำเร็จ ${parsed.length} รายการ`);
          }
        };
        reader.readAsText(files[0]);
      } else {
        showToast(`เกิดข้อผิดพลาดในการอ่านไฟล์: ${msg}`);
      }
    }
  };


  // Sync actions
  const handleSmartSyncAll = async () => {
    const jobRecordsToApply = stagingData
      ? stagingData.filter((r) => selectedIds.has(r.id) && isSelectable(r))
      : [];
    const tripsToApply = stagingTransport
      ? stagingTransport.filter((t) => selectedTransportIds.has(t.id))
      : [];

    if (jobRecordsToApply.length === 0 && tripsToApply.length === 0) {
      showToast("⚠️ ไม่มีรายการที่จะบันทึก (กรุณาเลือกอย่างน้อย 1 รายการ)");
      return;
    }

    let finalJobsList = [...jobs];
    let changedJobs: JobRecord[] = [];

    if (jobRecordsToApply.length > 0) {
      const res = computeChangedJobs(jobRecordsToApply, jobs);
      finalJobsList = res.updatedJobsList;
      changedJobs = res.changedJobs;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setIsProcessing(true);
    try {
      const resp = await fetch("/api/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "smart_sync",
          deltaJobs: changedJobs,
          trips: tripsToApply,
        }),
      });
      const res = await resp.json().catch(() => ({}));
      if (!resp.ok || !res.ok) {
        throw new Error(res.error || `ไม่สามารถบันทึกข้อมูลได้ (HTTP ${resp.status})`);
      }

      const msg =
        res.message ||
        `⚡ ซิงก์ข้อมูลสำเร็จ! บันทึกงาน ${changedJobs.length} งาน และเที่ยวรถ ${tripsToApply.length} เที่ยวเรียบร้อยแล้ว`;
      const hasTrips = tripsToApply.length > 0 && Boolean(onApplyTransportUpload);
      if (changedJobs.length > 0) {
        onApplyUpload(res.jobs || finalJobsList, msg, hasTrips);
      }
      if (hasTrips && onApplyTransportUpload) {
        onApplyTransportUpload(res.transport || transport, msg);
      }
      showToast(msg);
      handleClearAll();
    } catch (err: unknown) {
      const m = err instanceof Error ? err.message : String(err);
      showToast(`เกิดข้อผิดพลาดในการซิงก์ข้อมูล: ${m}`);
    } finally {
      savingRef.current = false;
      setIsProcessing(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!stagingData || stagingData.length === 0) return;

    const recordsToApply = stagingData.filter(
      (r) => selectedIds.has(r.id) && isSelectable(r)
    );
    if (recordsToApply.length === 0) {
      showToast(
        "⚠️ ไม่มีรายการที่จะบันทึก (งานเดิมที่ไม่เปลี่ยนวันเวลาถูกข้ามเพื่อไม่ให้งานบวม)"
      );
      return;
    }

    const { updatedJobsList, changedJobs, applyNew, dateUpdatedCount } =
      computeChangedJobs(recordsToApply, jobs);

    if (changedJobs.length === 0) {
      showToast("🛡️ ปลอดภัย: ไม่พบงานใหม่หรือข้อมูลที่เปลี่ยนแปลง");
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const response = await fetch("/api/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply", deltaJobs: changedJobs }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) {
        throw new Error(result.error || `ไม่สามารถบันทึกข้อมูลลงระบบได้ (HTTP ${response.status})`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`บันทึกข้อมูลไม่สำเร็จ: ${msg}`);
      return;
    } finally {
      savingRef.current = false;
    }

    const summaryParts: string[] = [];
    if (applyNew > 0) summaryParts.push(`✨ เพิ่มงานใหม่ ${applyNew} งาน`);
    if (dateUpdatedCount > 0)
      summaryParts.push(
        `🔄 อัปเดตกำหนดการ/ข้อมูลใบขน ${dateUpdatedCount} งาน (ไม่บวม)`
      );

    const summaryText =
      summaryParts.join(" • ") || `บันทึกเรียบร้อย (${updatedJobsList.length} งาน)`;
    // ถ้ายังมีเที่ยวรถรอตรวจ ให้อยู่หน้าเดิม ไม่ให้ preview หาย
    onApplyUpload(updatedJobsList, summaryText, Boolean(stagingTransport));
    showToast(summaryText);
    setStagingData(null);
    if (!stagingTransport) {
      handleClearAll();
    }
  };

  const handleConfirmApplyTransport = async () => {
    if (!stagingTransport || stagingTransport.length === 0) return;

    const tripsToApply = stagingTransport.filter((t) =>
      selectedTransportIds.has(t.id)
    );
    if (tripsToApply.length === 0) {
      showToast("กรุณาเลือกเที่ยวรถที่ต้องการนำเข้าอย่างน้อย 1 รายการ");
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const resp = await fetch("/api/uploads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_transport",
          trips: tripsToApply,
        }),
      });
      const res = await resp.json().catch(() => ({}));
      if (!resp.ok || !res.ok) {
        throw new Error(res.error || `ไม่สามารถบันทึกเที่ยวรถได้ (HTTP ${resp.status})`);
      }

      const summaryText =
        res.message ||
        `✨ นำเข้าเที่ยวรถสำเร็จ ${tripsToApply.length} เที่ยวรถ (บันทึกลงตารางเดินรถในประเทศแล้ว)`;
      if (onApplyTransportUpload && Array.isArray(res.transport)) {
        onApplyTransportUpload(res.transport, summaryText, Boolean(stagingData));
      } else {
        showToast(summaryText);
        onSyncNow();
      }

      setStagingTransport(null);
      if (!stagingData) {
        handleClearAll();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`เกิดข้อผิดพลาดในการบันทึกเที่ยวรถ: ${msg}`);
    } finally {
      savingRef.current = false;
    }
  };



  return (
    <div className="space-y-6">
      {/* 1. TOP DROPZONE & PROGRESS */}
      <StagingDropzone
        autoApplyOnDrop={autoApplyOnDrop}
        setAutoApplyOnDrop={setAutoApplyOnDrop}
        uploadedFilesList={uploadedFilesList}
        uploadProgress={uploadProgress}
        isProcessing={isProcessing}
        onFilesDrop={handleNativeFilesUpload}
        onSyncNow={onSyncNow}
        uploadSummary={uploadSummary}
        stagingTransport={stagingTransport}
        stagingData={stagingData}
        selectedIds={selectedIds}
        selectedTransportIds={selectedTransportIds}
        countNewTransport={countNewTransport}
        countDateUpdatesTransport={countDateUpdatesTransport}
        countUnchangedTransport={countUnchangedTransport}
        countGenuineNew={countGenuineNew}
        countDateUpdates={countDateUpdates}
        countCustomsUpdates={countCustomsUpdates}
        countLockedOld={countLockedOld}
        countUnchanged={countUnchanged}
        onSmartSyncAll={handleSmartSyncAll}
        onClearAll={() => {
          handleClearAll();
          setFreightPreview(null);
        }}
      />

      {/* 1.5 สถานะงาน Freight จาก PDF สรุปงาน */}
      {freightPreview && (
        <FreightStatusPreview
          preview={freightPreview}
          saving={savingFreight}
          onConfirm={handleConfirmFreight}
          onCancel={() => setFreightPreview(null)}
        />
      )}

      {/* 2. STAGING JOBS TABLE */}
      {stagingData && stagingData.length > 0 && (
        <StagingJobsTable
          stagingData={stagingData}
          filteredStaging={filteredStaging}
          pagedStaging={pagedStaging}
          selectedIds={selectedIds}
          previewFilter={previewFilter}
          setPreviewFilter={setPreviewFilter}
          previewQ={previewQ}
          setPreviewQ={setPreviewQ}
          editingId={editingId}
          editForm={editForm}
          setEditForm={setEditForm}
          currentPage={currentPage}
          setCurrentPage={setCurrentPage}
          pageSize={pageSize}
          setPageSize={setPageSize}
          safeCurrentPage={safeCurrentPage}
          totalPages={totalPages}
          countGenuineNew={countGenuineNew}
          countDateUpdates={countDateUpdates}
          countCustomsUpdates={countCustomsUpdates}
          countUnchanged={countUnchanged}
          countLockedOld={countLockedOld}
          countActionable={countActionable}
          selNewCount={selNewCount}
          selUpdateCount={selUpdateCount}
          selCustomsUpdateCount={selCustomsUpdateCount}
          selDateUpdateCount={selDateUpdateCount}
          toggleSelectRow={toggleSelectRow}
          setSelectedIds={setSelectedIds}
          handleSelectSafeOnly={handleSelectSafeOnly}
          handleDeselectAll={handleDeselectAll}
          handleAddNewRow={handleAddNewRow}
          handleConfirmApply={handleConfirmApply}
          handleStartEdit={handleStartEdit}
          handleCancelEdit={handleCancelEdit}
          handleSaveEdit={handleSaveEdit}
          handleDeleteRow={handleDeleteRow}
        />
      )}

      <MissingTripsPanel trips={missingTrips} />

      {/* 3. STAGING TRANSPORT TABLE */}
      {stagingTransport && stagingTransport.length > 0 && (
        <StagingTransportTable
          stagingTransport={stagingTransport}
          filteredTransportStaging={filteredTransportStaging}
          pagedTransportStaging={pagedTransportStaging}
          selectedTransportIds={selectedTransportIds}
          transportFilter={transportFilter}
          setTransportFilter={setTransportFilter}
          transportQ={transportQ}
          setTransportQ={setTransportQ}
          setTransportPage={setTransportPage}
          transportPageSize={transportPageSize}
          setTransportPageSize={setTransportPageSize}
          safeCurrentTransportPage={safeCurrentTransportPage}
          totalTransportPages={totalTransportPages}
          countNewTransport={countNewTransport}
          countDateUpdatesTransport={countDateUpdatesTransport}
          countUnchangedTransport={countUnchangedTransport}
          toggleSelectTransport={toggleSelectTransport}
          handleSelectSafeTransportOnly={handleSelectSafeTransportOnly}
          handleSelectAllTransport={handleSelectAllTransport}
          handleDeselectAllTransport={handleDeselectAllTransport}
          handleConfirmApplyTransport={handleConfirmApplyTransport}
        />
      )}
    </div>
  );
}
