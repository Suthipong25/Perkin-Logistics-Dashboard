import { describe, expect, it } from "vitest";
import { classifyJob, computeNextAction, isStageAdvance, withJoinAdvancedStatus } from "@/domain/jobs/job-status";
import { getJobMonth, jobDeadline } from "@/domain/jobs/job-dates";
import { buildUpdatedJob, customsRank, mergeStagingJobRows } from "@/domain/jobs/job-merge";
import { transportStatus } from "@/domain/transport/trip-status";
import { shiftDay } from "@/domain/time";
import { makeJob, makeTrip } from "../helpers";

describe("job status", () => {
  it("classifies from status / detail / raw text", () => {
    expect(classifyJob(makeJob({ jobNo: "A", status: "Completed" }))).toBe("Completed");
    expect(classifyJob(makeJob({ jobNo: "A", statusRaw: "Job Cancel" }))).toBe("Cancelled");
    expect(classifyJob(makeJob({ jobNo: "A", statusDetail: "Job Booking Request" }))).toBe("Booking");
    expect(classifyJob(makeJob({ jobNo: "A", statusDetail: "Job Waiting" }))).toBe("Waiting");
    expect(classifyJob(makeJob({ jobNo: "A" }))).toBe("Control");
  });

  describe("withJoinAdvancedStatus (Freight ยืมสถานะจากงานชิปปิ้งที่ Join)", () => {
    const frt = (jobNo: string, statusDetail: string) =>
      makeJob({ jobNo, id: `freight:${jobNo}`, service: "Freight", statusDetail });

    it("advances a freight row to the linked shipping job's later stage", () => {
      const ship = makeJob({ jobNo: "SHSI26120009", joinNo: "SI26110028 (SEA)", status: "Completed", statusDetail: "Job Complete" });
      const [out] = withJoinAdvancedStatus([frt("SI26110028", "Job Control")], [ship]);
      expect(classifyJob(out)).toBe("Completed");
      expect(out.statusDetail).toBe("Job Complete");
    });

    it("uses the most advanced of several linked shipping jobs", () => {
      const a = makeJob({ jobNo: "SHSI1", joinNo: "SI1", statusDetail: "Job Waiting" });
      const b = makeJob({ jobNo: "SHSI2", joinNo: "SI1", statusDetail: "Job Control" });
      const [out] = withJoinAdvancedStatus([frt("SI1", "Job Control")], [a, b]);
      expect(classifyJob(out)).toBe("Waiting");
    });

    it("never moves a freight row backwards, and ignores cancelled / non-freight rows", () => {
      const ship = makeJob({ jobNo: "SHSI1", joinNo: "SI1", statusDetail: "Job Control" });
      const done = frt("SI1", "Job Complete");
      const cancelledShip = makeJob({ jobNo: "SHSI2", joinNo: "SI2", statusDetail: "Job Cancel" });
      const plain = makeJob({ jobNo: "SI3", statusDetail: "Job Control" });
      const doneShip = makeJob({ jobNo: "SHSI3", joinNo: "SI3", status: "Completed", statusDetail: "Job Complete" });
      const rows = [done, frt("SI2", "Job Control"), plain];
      const out = withJoinAdvancedStatus(rows, [ship, cancelledShip, doneShip]);
      expect(out[0]).toBe(done);
      expect(classifyJob(out[1])).toBe("Control");
      expect(out[2]).toBe(plain);
    });
  });

  it("only allows forward moves (cancel/uncancel always allowed)", () => {
    expect(isStageAdvance("Control", "Waiting")).toBe(true);
    expect(isStageAdvance("Completed", "Control")).toBe(false);
    expect(isStageAdvance("Control", "Control")).toBe(false);
    expect(isStageAdvance("Completed", "Cancelled")).toBe(true);
    expect(isStageAdvance("Cancelled", "Booking")).toBe(true);
  });

  it("next customs action infers earlier steps from later evidence", () => {
    expect(computeNextAction(makeJob({ jobNo: "A" }))).toBe("รอออก Draft ใบขน");
    expect(computeNextAction(makeJob({ jobNo: "A", declarationNo: "A123" } as never))).toBe("รอแลก DO");
    expect(computeNextAction(makeJob({ jobNo: "A", status: "Completed" }))).toBeNull();
  });
});

describe("job dates", () => {
  it("export jobs use ETD, import jobs use ETA", () => {
    expect(jobDeadline(makeJob({ jobNo: "SHSE26110001", etd: "2026-11-02", eta: "2026-11-20" }))).toEqual({ date: "2026-11-02", label: "ETD" });
    expect(jobDeadline(makeJob({ jobNo: "SHSI26110001", etd: "2026-11-02", eta: "2026-11-20" }))).toEqual({ date: "2026-11-20", label: "ETA" });
  });

  it("falls back to job number yymm for month", () => {
    expect(getJobMonth(makeJob({ jobNo: "SHSI26090001", eta: null, etd: null, jobDate: null }))).toBe("2026-09");
  });
});

describe("job merge", () => {
  it("does not move status backwards from an older file", () => {
    const existing = makeJob({ jobNo: "A", status: "Completed", statusDetail: "Job Complete" });
    const merged = buildUpdatedJob(existing, { isStatusChanged: true, hasExplicitStatus: true, status: "In Progress", statusDetail: "Job Control" });
    expect(merged.status).toBe("Completed");
  });

  it("customs status 0409 completes the job", () => {
    const merged = buildUpdatedJob(makeJob({ jobNo: "A" }), { customsStatus: "0409" });
    expect(merged).toMatchObject({ status: "Completed", cleared: true, doReleased: true });
    expect(customsRank("0409")).toBeGreaterThan(customsRank("0109"));
  });

  it("merging rows that point to different jobs marks them ambiguous", () => {
    const merged = mergeStagingJobRows({ jobNo: "A", targetId: "1" }, { jobNo: "A", targetId: "2" });
    expect(merged.isAmbiguous).toBe(true);
  });
});

describe("transport status", () => {
  const today = "2026-11-15";
  it("invoice = Complete, before delivery = Booking, after = Control", () => {
    expect(transportStatus(makeTrip({ tripNo: "T", invoiceNo: "INV-1" } as never), today)).toBe("Complete");
    expect(transportStatus(makeTrip({ tripNo: "T", deliverDate: "2026-11-20" } as never), today)).toBe("Booking");
    expect(transportStatus(makeTrip({ tripNo: "T", deliverDate: "2026-11-10" } as never), today)).toBe("Control");
    expect(transportStatus(makeTrip({ tripNo: "T", status: "ยกเลิก" } as never), today)).toBe("Cancelled");
  });

  it("ERP status from the TRUCK summary PDF wins over invoice / delivery date", () => {
    // ERP ปิดงานแล้วแต่ยังไม่มีเลข INV ในระบบ
    expect(transportStatus(makeTrip({ tripNo: "T", deliverDate: "2026-11-10", erpStatus: "Job Complete" } as never), today)).toBe("Complete");
    // ออก IV แล้ว แต่ ERP ยังเป็น Control
    expect(transportStatus(makeTrip({ tripNo: "T", invoiceNo: "IV26110230", erpStatus: "Job Control" } as never), today)).toBe("Control");
    expect(transportStatus(makeTrip({ tripNo: "T", erpStatus: "Job Booking Request" } as never), today)).toBe("Booking");
    // ยกเลิกในระบบยังชนะ
    expect(transportStatus(makeTrip({ tripNo: "T", status: "ยกเลิก", erpStatus: "Job Control" } as never), today)).toBe("Cancelled");
  });
});

describe("time", () => {
  it("shiftDay crosses month boundaries", () => {
    expect(shiftDay("2026-11-30", 1)).toBe("2026-12-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
  });
});
