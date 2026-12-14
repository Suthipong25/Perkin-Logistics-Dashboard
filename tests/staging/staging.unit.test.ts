import { describe, expect, it } from "vitest";
import { buildJobIndex } from "@/domain/jobs/job-match";
import { buildStagingRecords, type StagingBuildContext } from "@/components/dashboard/staging/build-staging-records";
import { computeChangedJobs, isActionableTrip } from "@/components/dashboard/staging/apply-staging";
import type { StagingRecord, StagingTransportRecord } from "@/components/dashboard/staging/types";
import { makeJob } from "../helpers";

function ctxFor(jobs = [makeJob({ jobNo: "SHSI26110001", eta: "2026-11-10", customer: "ACME" })]): StagingBuildContext {
  return {
    jobIndex: buildJobIndex(jobs),
    jobsById: new Map(jobs.map((j) => [String(j.id), j] as const)),
    isCustomsDetected: false,
  };
}

describe("buildStagingRecords", () => {
  it("existing job with a new ETA → update with a readable diff", () => {
    const [rec] = buildStagingRecords([{ jobNo: "SHSI26110001", eta: "2026-11-15", customer: "ACME" }], ctxFor());
    expect(rec).toMatchObject({
      actionType: "update",
      targetId: "id-SHSI26110001",
      isDateChanged: true,
      dateChangeDiff: "ETA: 2026-11-10 ➔ 2026-11-15",
      isChanged: true,
    });
    expect(rec.validationNote).toContain("🔄 อัปเดต");
  });

  it("existing job with nothing new → unchanged note, not changed", () => {
    const [rec] = buildStagingRecords([{ jobNo: "SHSI26110001", eta: "2026-11-10", customer: "ACME" }], ctxFor());
    expect(rec.isChanged).toBe(false);
    expect(rec.validationNote).toContain("⚪ งานเดิมในระบบแล้ว");
  });

  it("server targetId wins over number lookup", () => {
    const jobs = [makeJob({ jobNo: "SHSI26110001", id: "a" }), makeJob({ jobNo: "SHSI26110001", id: "b" })];
    const [rec] = buildStagingRecords([{ jobNo: "SHSI26110001", targetId: "b", eta: "2026-12-01" }], ctxFor(jobs));
    expect(rec.targetId).toBe("b");
    expect(rec.isAmbiguous).toBe(false);
  });

  it("duplicate job numbers without targetId → ambiguous, never changed", () => {
    const jobs = [makeJob({ jobNo: "SHSI26110001", id: "a" }), makeJob({ jobNo: "SHSI26110001", id: "b" })];
    const [rec] = buildStagingRecords([{ jobNo: "SHSI26110001", isAmbiguous: true, eta: "2026-12-01" }], ctxFor(jobs));
    expect(rec).toMatchObject({ isAmbiguous: true, isChanged: false, validationStatus: "warning" });
  });

  it("new job: genuine / old month / blank dummy", () => {
    const rows = [
      { jobNo: "SHSI26120009", eta: "2026-12-05", customer: "NEWCO", containerType: "1x40HC" },
      { jobNo: "SHSI25110009", eta: "2025-11-05", customer: "OLDCO", containerType: "1x20" },
      { jobNo: "SHSI26120010", eta: "2026-12-05" },
    ];
    const [genuine, old, blank] = buildStagingRecords(rows, ctxFor());
    expect(genuine).toMatchObject({ actionType: "new", isGenuineNew: true, customer: "NEWCO" });
    expect(old).toMatchObject({ actionType: "new", isPastOrOld: true, isGenuineNew: false, validationStatus: "warning" });
    expect(blank).toMatchObject({ actionType: "new", isBlankDummy: true, customer: "ลูกค้าใหม่" });
  });

  it("customs status only counts when it moves forward", () => {
    const jobs = [makeJob({ jobNo: "SHSI26110001", customsStatus: "0309" } as never)];
    const [forward, backward] = buildStagingRecords(
      [
        { jobNo: "SHSI26110001", customsStatus: "0409", fileType: "customs" },
        { jobNo: "SHSI26110001", customsStatus: "0109", fileType: "customs" },
      ],
      ctxFor(jobs)
    );
    expect(forward.customsChangeDiff).toContain("สถานะใบขน: 0309 ➔ 0409");
    expect(backward.customsChangeDiff).not.toContain("สถานะใบขน");
  });

  it("placeholder declaration numbers are dropped", () => {
    const [rec] = buildStagingRecords([{ jobNo: "SHSI26110001", declarationNo: "NORMAL" }], ctxFor());
    expect(rec.declarationNo).toBeUndefined();
  });
});

describe("computeChangedJobs", () => {
  const stg = (o: Partial<StagingRecord>): StagingRecord => ({ id: o.jobNo!, actionType: "new", ...o }) as StagingRecord;

  it("updates matched jobs, appends new ones once, skips ambiguous and blanks", () => {
    const jobs = [makeJob({ jobNo: "SHSI26110001", eta: "2026-11-10" })];
    const res = computeChangedJobs(
      [
        stg({ jobNo: "SHSI26110001", actionType: "update", targetId: "id-SHSI26110001", isDateChanged: true, eta: "2026-11-20" }),
        stg({ jobNo: "SHSI26120009", customer: "NEWCO", eta: "2026-12-05" }),
        stg({ jobNo: "SHSI26120009", customer: "NEWCO", eta: "2026-12-05" }),
        stg({ jobNo: "SHSI26120010", isBlankDummy: true }),
        stg({ jobNo: "SHSI26120011", isAmbiguous: true }),
      ],
      jobs
    );
    expect(res.dateUpdatedCount).toBe(1);
    expect(res.applyNew).toBe(1);
    expect(res.updatedJobsList).toHaveLength(2);
    expect(res.updatedJobsList[0].eta).toBe("2026-11-20");
    expect(jobs[0].eta).toBe("2026-11-10"); // ไม่แก้ array เดิม
  });

  it("unchanged update rows produce nothing", () => {
    const jobs = [makeJob({ jobNo: "SHSI26110001" })];
    const res = computeChangedJobs([stg({ jobNo: "SHSI26110001", actionType: "update", targetId: "id-SHSI26110001" })], jobs);
    expect(res.changedJobs).toHaveLength(0);
  });
});

describe("isActionableTrip", () => {
  const t = (o: Partial<StagingTransportRecord>) => ({ id: "1", ...o }) as StagingTransportRecord;
  it("new or changed trips only", () => {
    expect(isActionableTrip(t({ isNew: true }))).toBe(true);
    expect(isActionableTrip(t({ isDriverChanged: true }))).toBe(true);
    expect(isActionableTrip(t({ isNew: false }))).toBe(false);
  });
});
