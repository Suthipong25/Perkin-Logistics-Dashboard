/**
 * ตัวกรอง ค้นหา แบ่งหน้า และตัวนับของตาราง Staging เที่ยวรถ (แยกจาก StagingUploadView)
 */
import { useMemo, useState } from "react";
import type { StagingTransportRecord, TransportFilterType } from "./types";

export function useStagingTransportView(stagingTransport: StagingTransportRecord[] | null) {
  const [transportFilter, setTransportFilter] =
    useState<TransportFilterType>("new");
  const [transportQ, setTransportQ] = useState("");
  const [transportPage, setTransportPage] = useState<number>(1);
  const [transportPageSize, setTransportPageSize] = useState<number>(25);

  const countNewTransport = useMemo(
    () =>
      stagingTransport?.filter((t) => t.isNew || t.actionType === "new")
        .length || 0,
    [stagingTransport]
  );
  const countDateUpdatesTransport = useMemo(
    () =>
      stagingTransport?.filter(
        (t) =>
          (!t.isNew || t.actionType === "update") &&
          (t.isDateChanged || t.isDriverChanged || t.isPlateChanged)
      ).length || 0,
    [stagingTransport]
  );
  const countUnchangedTransport = useMemo(
    () =>
      stagingTransport?.filter(
        (t) =>
          (!t.isNew || t.actionType === "update") &&
          !t.isDateChanged &&
          !t.isDriverChanged &&
          !t.isPlateChanged
      ).length || 0,
    [stagingTransport]
  );

  const filteredTransportStaging = useMemo(() => {
    if (!stagingTransport) return [];
    let list = [...stagingTransport];
    if (transportFilter === "new") {
      list = list.filter((t) => t.isNew || t.actionType === "new");
    } else if (transportFilter === "date_updates") {
      list = list.filter(
        (t) => t.isDateChanged || t.isDriverChanged || t.isPlateChanged
      );
    } else if (transportFilter === "existing") {
      list = list.filter(
        (t) =>
          !t.isNew &&
          t.actionType === "update" &&
          !t.isDateChanged &&
          !t.isDriverChanged &&
          !t.isPlateChanged
      );
    }
    if (transportQ.trim()) {
      const q = transportQ.toLowerCase();
      list = list.filter((t) =>
        [
          t.tripNo,
          t.transportNo,
          t.jobNo,
          t.customer,
          t.plateNo,
          t.driverName,
          t.driver,
          t.transporter,
          t.container,
          t.pickupLocation,
          t.deliveryLocation,
          t.status,
        ].some((v) => String(v || "").toLowerCase().includes(q))
      );
    }
    return list;
  }, [stagingTransport, transportFilter, transportQ]);

  const totalTransportPages = Math.max(
    1,
    Math.ceil(filteredTransportStaging.length / transportPageSize)
  );
  const safeCurrentTransportPage = Math.min(transportPage, totalTransportPages);
  const pagedTransportStaging = useMemo(() => {
    const start = (safeCurrentTransportPage - 1) * transportPageSize;
    return filteredTransportStaging.slice(start, start + transportPageSize);
  }, [filteredTransportStaging, safeCurrentTransportPage, transportPageSize]);

  return {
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
  };
}
