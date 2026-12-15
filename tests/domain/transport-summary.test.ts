import { describe, expect, it } from "vitest";
import { diffTripErpStatus, parseTruckSummaryText } from "@/lib/transport-summary";
import { makeTrip } from "../helpers";

describe("parseTruckSummaryText (PDF แผนก TRUCK)", () => {
  it("reads TS job numbers with their status, including blank and multi-word statuses", () => {
    const map = parseTruckSummaryText(
      [
        "No. JOB NAME STATUS PAYMENT NAME OPEN DATE DAYS",
        "1 TS26010003 Job Complete 0.00 LINQ TECHNOLOGY CORPORATION CO., LTD. 357",
        "2 TS26120011 Job Control 1,250.00 WANNA ONE TRADING CO.,LTD 12",
        "3 TS26120020 Job Booking Request 0.00 SAVE LOGISTICS 3",
        "4 TS26120021 0.00 SAVE LOGISTICS 3",
        "5 SI26110028 Job Complete 0.00 OTHER 3",
      ].join("\n"),
    );
    expect(Object.fromEntries(map)).toEqual({
      TS26010003: "Job Complete",
      TS26120011: "Job Control",
      TS26120020: "Job Booking Request",
      TS26120021: "",
    });
  });
});

describe("diffTripErpStatus", () => {
  const today = "2026-12-15";
  const trips = [
    makeTrip({ tripNo: "TS1", deliverDate: "2026-11-01", customer: "A" } as never), // Control → Complete
    makeTrip({ tripNo: "TS2", invoiceNo: "IV1", customer: "B" } as never), // Complete → Complete (ERP บันทึก แต่จอไม่เปลี่ยน)
    makeTrip({ tripNo: "TS3", deliverDate: "2026-11-01", erpStatus: "Job Control" } as never), // ค่าเดิมตรงแล้ว
    makeTrip({ tripNo: "TS4", invoiceNo: "IV2" } as never), // PDF ว่าง → ไม่ทับ
  ];
  const summary = new Map([
    ["TS1", "Job Complete"],
    ["TS2", "Job Complete"],
    ["TS3", "Job Control"],
    ["TS4", ""],
    ["TS9", "Job Complete"], // ไม่มีในระบบ → ไม่เพิ่มเที่ยวใหม่
  ]);

  it("saves only trips whose ERP status changed, and lists the ones whose dashboard status changes", () => {
    const res = diffTripErpStatus(trips, summary, today);
    expect(res.updates.map((u) => u.tripNo)).toEqual(["TS1", "TS2"]);
    expect(res.updates[0]).toEqual({ tripNo: "TS1", transportNo: "TS1", erpStatus: "Job Complete" });
    expect(res.changes).toEqual([{ tripNo: "TS1", customer: "A", from: "Control", to: "Complete" }]);
    expect(res.unknown).toBe(1);
  });
});
