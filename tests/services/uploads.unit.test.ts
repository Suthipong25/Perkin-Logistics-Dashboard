import { describe, expect, it } from "vitest";
import { stageTrip } from "@/server/services/uploads/stage-trip";
import { findMissingTrips } from "@/server/services/uploads/missing-trips";
import { sanitizeJobPatch } from "@/server/services/jobs/job-edit-service";
import { ServiceError } from "@/server/services/service-error";
import { makeTrip } from "../helpers";

const noJobs = () => false;

describe("stageTrip", () => {
  it("skips rows without a trip number", () => {
    expect(stageTrip({ jobNo: "X" }, undefined, noJobs)).toBeNull();
  });

  it("existing trip with identical data is not actionable", () => {
    const t = { tripNo: "ts1", deliverDate: "2026-11-03T00:00:00" };
    const r = stageTrip(t, { tripNo: "TS1", deliverDate: "2026-11-03" }, noJobs)!;
    expect(r).toMatchObject({ key: "TS1", actionable: false, trip: { actionType: "update", isDateChanged: false } });
    expect(r.trip.validationNote).toContain("ข้อมูลตรงกัน");
  });

  it("Performance report fields count as an update", () => {
    const r = stageTrip({ tripNo: "TS1", invoiceNo: "INV-9" }, { tripNo: "TS1", invoiceNo: "INV-1" }, noJobs)!;
    expect(r.actionable).toBe(true);
    expect(r.trip.dateChangeDiff).toBe("Inv No: INV-1 ➔ INV-9");
  });

  it("driver/plate change on a new trip is not flagged as a change", () => {
    const r = stageTrip({ tripNo: "TS2", driverName: "A", plateNo: "1" }, undefined, noJobs)!;
    expect(r.trip).toMatchObject({ isNew: true, isDriverChanged: false, isPlateChanged: false });
  });
});

describe("findMissingTrips", () => {
  const existing = [
    makeTrip({ tripNo: "TS26110001" }),
    makeTrip({ tripNo: "TS26110002", status: "Cancelled" } as never),
    makeTrip({ tripNo: "TS26120001" }),
  ];
  const keys = new Set(existing.map((t) => t.tripNo as string));

  it("only checks months fully covered by the report and skips cancelled trips", () => {
    const staged = new Map([["TS26110050", { tripNo: "TS26110050", reportFrom: "2026-11-01", reportTo: "2026-11-30" }]]);
    expect(findMissingTrips(existing, keys, staged).map((t) => t.tripNo)).toEqual(["TS26110001"]);
  });

  it("partial-month report flags nothing", () => {
    const staged = new Map([["TS26110050", { tripNo: "TS26110050", reportFrom: "2026-11-01", reportTo: "2026-11-15" }]]);
    expect(findMissingTrips(existing, keys, staged)).toEqual([]);
  });

  it("empty upload flags nothing", () => {
    expect(findMissingTrips(existing, keys, new Map())).toEqual([]);
  });
});

describe("sanitizeJobPatch", () => {
  it("drops fields that are not editable", () => {
    expect(sanitizeJobPatch({ customer: "x", status: "Completed", eta: "2026-01-01" })).toEqual({ eta: "2026-01-01" });
  });

  it("throws 400 ServiceError on wrong type", () => {
    expect(() => sanitizeJobPatch({ doReleased: 1 })).toThrow(ServiceError);
    try {
      sanitizeJobPatch({ remark: 1 });
    } catch (e) {
      expect((e as ServiceError).status).toBe(400);
    }
  });
});
