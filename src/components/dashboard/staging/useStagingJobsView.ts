/**
 * ตัวกรอง ค้นหา แบ่งหน้า และตัวนับของตาราง Staging งาน (แยกจาก StagingUploadView)
 * รับ stagingData/selectedIds จากภายนอก เพราะตัวอัปโหลดและการแก้ไขแถวเป็นเจ้าของข้อมูลนั้น
 */
import { useMemo, useState } from "react";
import type { StagingFilterType, StagingRecord } from "./types";

export function useStagingJobsView(stagingData: StagingRecord[] | null, selectedIds: Set<string>) {
  const [previewFilter, setPreviewFilter] =
    useState<StagingFilterType>("new");
  const [previewQ, setPreviewQ] = useState("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const countGenuineNew = useMemo(
    () =>
      stagingData?.filter((r) => r.isGenuineNew && r.actionType === "new")
        .length || 0,
    [stagingData]
  );
  const countDateUpdates = useMemo(
    () =>
      stagingData?.filter(
        (r) => r.actionType === "update" && (r.isDateChanged || r.isStatusChanged)
      ).length || 0,
    [stagingData]
  );
  const countCustomsUpdates = useMemo(
    () =>
      stagingData?.filter(
        (r) => r.actionType === "update" && r.isCustomsChanged
      ).length || 0,
    [stagingData]
  );
  const countUnchanged = useMemo(
    () =>
      stagingData?.filter(
        (r) =>
          r.actionType === "update" &&
          !r.isDateChanged &&
          !r.isCustomsChanged &&
          !r.isStatusChanged
      ).length || 0,
    [stagingData]
  );
  const countLockedOld = useMemo(
    () =>
      stagingData?.filter(
        (r) => (r.isPastOrOld || r.isBlankDummy) && r.actionType === "new"
      ).length || 0,
    [stagingData]
  );
  const selNewCount = useMemo(
    () =>
      stagingData?.filter(
        (r) =>
          selectedIds.has(r.id) && r.isGenuineNew && r.actionType === "new"
      ).length || 0,
    [stagingData, selectedIds]
  );
  const selDateUpdateCount = useMemo(
    () =>
      stagingData?.filter(
        (r) =>
          selectedIds.has(r.id) &&
          r.actionType === "update" &&
          (r.isDateChanged || r.isStatusChanged)
      ).length || 0,
    [stagingData, selectedIds]
  );
  const selCustomsUpdateCount = useMemo(
    () =>
      stagingData?.filter(
        (r) =>
          selectedIds.has(r.id) &&
          r.actionType === "update" &&
          r.isCustomsChanged
      ).length || 0,
    [stagingData, selectedIds]
  );
  const countActionable =
    countGenuineNew +
    (stagingData?.filter(
      (r) =>
        r.actionType === "update" &&
        (r.isDateChanged || r.isCustomsChanged || r.isStatusChanged)
    ).length || 0);
  const selUpdateCount =
    stagingData?.filter(
      (r) =>
        selectedIds.has(r.id) &&
        r.actionType === "update" &&
        (r.isDateChanged || r.isCustomsChanged || r.isStatusChanged)
    ).length || 0;

  const filteredStaging = useMemo(() => {
    if (!stagingData) return [];
    let list = [...stagingData];
    if (previewFilter === "new") {
      list = list.filter((r) => r.isGenuineNew && r.actionType === "new");
    } else if (previewFilter === "date_updates") {
      list = list.filter(
        (r) =>
          r.actionType === "update" && (r.isDateChanged || r.isStatusChanged)
      );
    } else if (previewFilter === "customs_updates") {
      list = list.filter(
        (r) => r.actionType === "update" && r.isCustomsChanged
      );
    } else if (previewFilter === "unchanged") {
      list = list.filter(
        (r) =>
          r.actionType === "update" &&
          !r.isDateChanged &&
          !r.isCustomsChanged &&
          !r.isStatusChanged
      );
    } else if (previewFilter === "locked_old") {
      list = list.filter(
        (r) => (r.isPastOrOld || r.isBlankDummy) && r.actionType === "new"
      );
    }
    if (previewQ.trim()) {
      const q = previewQ.toLowerCase();
      list = list.filter((r) =>
        [r.jobNo, r.joinNo, r.customer, r.declarationNo, r.invoiceNo, r.csName]
          .some((v) => String(v || "").toLowerCase().includes(q))
      );
    }
    return list;
  }, [stagingData, previewFilter, previewQ]);

  const totalPages = Math.max(1, Math.ceil(filteredStaging.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pagedStaging = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredStaging.slice(start, start + pageSize);
  }, [filteredStaging, safeCurrentPage, pageSize]);

  return {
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
  };
}
