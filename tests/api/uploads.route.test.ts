/**
 * Characterization tests: ล็อกพฤติกรรมของ POST /api/uploads ไว้ก่อน refactor
 * ไม่แตะฐานข้อมูลหรือไฟล์จริง — mock repository, auth, parser
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobRecord, TransportRecord } from "@/types/dashboard";
import { jsonRequest, makeJob, makeTrip, multipartRequest } from "../helpers";

const m = vi.hoisted(() => ({
  jobs: [] as JobRecord[],
  trips: [] as TransportRecord[],
  dbRequired: true,
  may: { transport: true, advances: true, freight: true, soa: true, safety: true },
  jobsUpsert: vi.fn(),
  tripsUpsert: vi.fn(),
  jobsMirror: vi.fn(),
  tripsMirror: vi.fn(),
  parse: vi.fn(),
}));

vi.mock("@/server/repositories", () => ({
  isDbRequired: () => m.dbRequired,
  jobsRepository: {
    list: async () => ({ data: m.jobs, source: "postgres", dbFailed: false }),
    upsert: m.jobsUpsert,
    mirrorToFile: m.jobsMirror,
  },
  transportRepository: {
    list: async () => ({ data: m.trips, source: "postgres", dbFailed: false }),
    upsert: m.tripsUpsert,
    mirrorToFile: m.tripsMirror,
  },
}));
vi.mock("@/lib/api-auth", () => ({ requireApiAccess: async () => ({ ok: true, user: "tester" }) }));
vi.mock("@/lib/permissions", () => ({ dataAccess: () => m.may }));
vi.mock("@/lib/activity-log", () => ({ withActivityLog: (_a: string, h: unknown) => h }));
vi.mock("@/lib/excel-parser", async (orig) => ({
  ...(await orig<typeof import("@/lib/excel-parser")>()),
  parseUploadedExcelBuffer: m.parse,
}));

import { POST } from "@/app/api/uploads/route";
const call = async (req: Request) => {
  const res = await (POST as (r: Request, c: unknown) => Promise<Response>)(req, {});
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  m.jobs = [
    makeJob({ id: "1", jobNo: "SHSI26110001", eta: "2026-11-05" }),
    makeJob({ id: "2", jobNo: "SHSI26110002", joinNo: "SI26110002" }),
    makeJob({ id: "3", jobNo: "DUP001", customer: "A" }),
    makeJob({ id: "4", jobNo: "DUP001", customer: "B" }),
  ];
  m.trips = [
    makeTrip({ tripNo: "TS26110001", jobNo: "SHSI26110001", driverName: "สมชาย", plateNo: "70-1111", deliverDate: "2026-11-03" } as never),
    makeTrip({ tripNo: "TS26110099", jobNo: "SHSI26110002", deliverDate: "2026-11-20" } as never),
  ];
  m.dbRequired = true;
  m.may = { transport: true, advances: true, freight: true, soa: true, safety: true };
  for (const fn of [m.jobsUpsert, m.tripsUpsert]) fn.mockReset().mockResolvedValue({ success: true, total: 0 });
  for (const fn of [m.jobsMirror, m.tripsMirror]) fn.mockReset().mockResolvedValue(undefined);
  m.parse.mockReset();
});

describe("JSON actions", () => {
  it("rejects a non-object body", async () => {
    const res = await call(jsonRequest("/api/uploads", "x"));
    expect(res.status).toBe(400);
  });

  it("rejects unknown action", async () => {
    const res = await call(jsonRequest("/api/uploads", { action: "nope" }));
    expect(res).toMatchObject({ status: 400, body: { ok: false } });
  });

  it("smart_sync saves jobs then trips, mirrors both, returns fresh data", async () => {
    const job = makeJob({ jobNo: "NEW1" });
    const trip = makeTrip({ tripNo: "TS1" });
    const res = await call(jsonRequest("/api/uploads", { action: "smart_sync", deltaJobs: [job], trips: [trip] }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, saved: true, smartSync: true, jobsUpdated: 1, transportUpdated: 1, totalJobs: 4, totalTransport: 2 });
    expect(m.jobsUpsert).toHaveBeenCalledWith([job]);
    expect(m.tripsUpsert).toHaveBeenCalledWith([trip]);
    expect(m.jobsMirror).toHaveBeenCalledWith([job]);
    expect(m.tripsMirror).toHaveBeenCalledWith([trip]);
  });

  it("smart_sync fails with 500 when DB required and jobs save fails (nothing mirrored)", async () => {
    m.jobsUpsert.mockResolvedValue({ success: false, total: 0, error: "boom" });
    const res = await call(jsonRequest("/api/uploads", { action: "smart_sync", jobs: [makeJob({ jobNo: "X" })] }));
    expect(res.status).toBe(500);
    expect(m.tripsUpsert).not.toHaveBeenCalled();
    expect(m.jobsMirror).not.toHaveBeenCalled();
  });

  it("smart_sync continues when DB not required; jobs is null", async () => {
    m.dbRequired = false;
    m.jobsUpsert.mockResolvedValue({ success: false, total: 0 });
    const res = await call(jsonRequest("/api/uploads", { action: "smart_sync", jobs: [makeJob({ jobNo: "X" })] }));
    expect(res.status).toBe(200);
    expect(res.body.jobs).toBeNull();
    expect(res.body.totalJobs).toBeUndefined();
  });

  it("smart_sync with trips but no transport permission → 403", async () => {
    m.may = { ...m.may, transport: false };
    const res = await call(jsonRequest("/api/uploads", { action: "smart_sync", trips: [makeTrip({ tripNo: "T" })] }));
    expect(res.status).toBe(403);
    expect(m.tripsUpsert).not.toHaveBeenCalled();
  });

  it("smart_sync without transport permission omits transport from response", async () => {
    m.may = { ...m.may, transport: false };
    const res = await call(jsonRequest("/api/uploads", { action: "smart_sync", jobs: [makeJob({ jobNo: "X" })] }));
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("transport");
    expect(res.body).not.toHaveProperty("totalTransport");
  });

  it("rejects invalid items (400) and oversize lists (413)", async () => {
    expect((await call(jsonRequest("/api/uploads", { action: "smart_sync", jobs: [{ jobNo: "" }] }))).status).toBe(400);
    const many = Array.from({ length: 10001 }, (_, i) => ({ jobNo: `J${i}` }));
    expect((await call(jsonRequest("/api/uploads", { action: "smart_sync", jobs: many }))).status).toBe(413);
    expect((await call(jsonRequest("/api/uploads", { action: "apply", jobs: many }))).status).toBe(413);
    expect((await call(jsonRequest("/api/uploads", { action: "apply_transport", trips: [{}] }))).status).toBe(400);
  });

  it("apply with full jobs list mirrors with fullReplace", async () => {
    const jobs = [makeJob({ jobNo: "A" })];
    const res = await call(jsonRequest("/api/uploads", { action: "apply", jobs }));
    expect(res.body).toMatchObject({ ok: true, saved: true, upsertedJobs: 1, totalJobs: 4 });
    expect(m.jobsMirror).toHaveBeenCalledWith(jobs, { fullReplace: true, createSnapshot: true });
  });

  it("apply with deltaJobs mirrors without fullReplace", async () => {
    const jobs = [makeJob({ jobNo: "A" })];
    await call(jsonRequest("/api/uploads", { action: "apply", deltaJobs: jobs, jobs: [] }));
    expect(m.jobsMirror).toHaveBeenCalledWith(jobs, { fullReplace: false, createSnapshot: true });
  });

  it("apply returns 500 when DB required and save fails", async () => {
    m.jobsUpsert.mockResolvedValue({ success: false, total: 0 });
    const res = await call(jsonRequest("/api/uploads", { action: "apply", jobs: [makeJob({ jobNo: "A" })] }));
    expect(res.status).toBe(500);
    expect(m.jobsMirror).not.toHaveBeenCalled();
  });

  it("apply_transport counts added vs updated trips", async () => {
    const trips = [
      { tripNo: "T1", isNew: true },
      { tripNo: "T2", actionType: "new" },
      { tripNo: "T3", actionType: "update" },
    ];
    const res = await call(jsonRequest("/api/uploads", { action: "apply_transport", trips }));
    expect(res.body).toMatchObject({ ok: true, saved: true, addedTrips: 2, updatedTrips: 1, totalTransport: 2 });
    expect(m.tripsMirror).toHaveBeenCalledWith(trips, { createSnapshot: true });
  });

  it("apply_transport without permission → 403", async () => {
    m.may = { ...m.may, transport: false };
    const res = await call(jsonRequest("/api/uploads", { action: "apply_transport", trips: [{ tripNo: "T" }] }));
    expect(res.status).toBe(403);
  });
});

describe("multipart upload", () => {
  const jobRows = () => [
    // งานเดิม มีการเปลี่ยนวันที่ → actionable update
    { jobNo: "SHSI26110001", eta: "2026-11-06", actionType: "update", isDateChanged: true, customer: "ลูกค้าทดสอบ" },
    // งานใหม่จริง
    { jobNo: "SHSI26120001", eta: "2026-12-02", actionType: "new", customer: "ลูกค้าใหม่ จำกัด", containerType: "40HC" },
    // งานเก่าก่อนปี 2026 → ไม่ใช่งานใหม่จริง
    { jobNo: "SHSI25010001", eta: "2025-01-02", actionType: "new", customer: "เก่า" },
    // เลขชั่วคราว
    { jobNo: "SH26120005", eta: "2026-12-03", actionType: "new", customer: "X" },
    // เลขซ้ำ ระบุแถวไม่ได้ → ambiguous
    { jobNo: "DUP001", actionType: "update", isChanged: true },
    // จับคู่ด้วยเลข Join
    { jobNo: "", joinNo: "SI26110002", actionType: "update", isStatusChanged: true },
  ];
  const tripRows = () => [
    // เที่ยวเดิม เปลี่ยนคนขับ
    { tripNo: "TS26110001", jobNo: "SHSI26110001", driverName: "สมหญิง", plateNo: "70-1111", deliverDate: "2026-11-03", reportFrom: "2026-11-01", reportTo: "2026-11-30" },
    // เที่ยวใหม่ ผูกกับงานที่มีในระบบ
    { tripNo: "TS26110002", jobNo: "SHSI26110002", deliverDate: "2026-11-21", reportFrom: "2026-11-01", reportTo: "2026-11-30" },
    // เที่ยวใหม่ ผูกกับงานใหม่จากไฟล์ jobs
    { tripNo: "TS26110003", jobNo: "SHSI26120001", reportFrom: "2026-11-01", reportTo: "2026-11-30" },
  ];

  beforeEach(() => {
    m.parse.mockImplementation((_b: Buffer, name: string) =>
      name.includes("trans")
        ? { ok: true, isTransport: true, transportTrips: tripRows() }
        : name.includes("bad")
        ? { ok: false, error: "อ่านไม่ได้" }
        : { ok: true, fileType: "fwd", fileTypeLabel: "FWD", rows: jobRows() }
    );
  });

  it("builds a staging preview (snapshot of full response)", async () => {
    const res = await call(multipartRequest("/api/uploads", [{ name: "jobs.xls" }, { name: "trans.xls" }, { name: "bad.xls" }]));
    expect(res.status).toBe(200);
    expect(res.body).toMatchSnapshot();
    expect(m.jobsUpsert).not.toHaveBeenCalled();
  });

  it("classifies job and trip rows", async () => {
    const { body } = await call(multipartRequest("/api/uploads", [{ name: "jobs.xls" }, { name: "trans.xls" }]));
    const byNo = Object.fromEntries(body.rows.map((r: { jobNo: string }) => [r.jobNo, r]));
    expect(byNo.SHSI26110001).toMatchObject({ targetId: "1", isGenuineNew: false });
    expect(byNo.SHSI26120001).toMatchObject({ isGenuineNew: true });
    expect(byNo.SHSI25010001).toMatchObject({ isPastOrOld: true, isGenuineNew: false });
    expect(byNo.SH26120005).toMatchObject({ isBlankDummy: true, isGenuineNew: false });
    expect(byNo.DUP001).toMatchObject({ isAmbiguous: true });
    expect(byNo.SHSI26110002).toMatchObject({ targetId: "2", joinNo: "SI26110002" });

    const trips = Object.fromEntries(body.transportTrips.map((t: { tripNo: string }) => [t.tripNo, t]));
    expect(trips.TS26110001).toMatchObject({ actionType: "update", isDriverChanged: true, isPlateChanged: false });
    expect(trips.TS26110002).toMatchObject({ actionType: "new", hasLinkedJob: true });
    expect(trips.TS26110003.validationNote).toContain("SHSI26120001");

    expect(body.files.map((f: { actionableCount: number }) => f.actionableCount)).toEqual([3, 3]);
    // TS26110099 มีในระบบ ไม่อยู่ในไฟล์ เดือน 11 ครอบคลุมทั้งเดือน
    expect(body.missingTrips).toEqual([expect.objectContaining({ tripNo: "TS26110099", jobNo: "SHSI26110002" })]);
    expect(body.missingTrips[0].hint).toContain("TS26110002");
  });

  it("autoApply saves only actionable, non-ambiguous rows", async () => {
    const res = await call(multipartRequest("/api/uploads", [{ name: "jobs.xls" }, { name: "trans.xls" }], { autoApply: "true" }));
    expect(res.body).toMatchObject({ ok: true, autoApplied: true, jobsUpdated: 3, transportUpdated: 3 });
    const savedJobs = m.jobsUpsert.mock.calls[0][0] as JobRecord[];
    expect(savedJobs.map((j) => j.jobNo).sort()).toEqual(["SHSI26110001", "SHSI26110002", "SHSI26120001"]);
    expect(m.jobsMirror).toHaveBeenCalledTimes(1);
    expect(m.tripsMirror).toHaveBeenCalledTimes(1);
    expect(res.body.message).toContain("ข้าม 1 งานที่เลขซ้ำ");
  });

  it("autoApply returns 500 when trips save fails, noting jobs were saved", async () => {
    m.tripsUpsert.mockResolvedValue({ success: false, total: 0 });
    const res = await call(multipartRequest("/api/uploads", [{ name: "jobs.xls" }, { name: "trans.xls" }], { autoApply: "true" }));
    expect(res.status).toBe(500);
    expect(res.body.error).toContain("(ส่วนงานบันทึกแล้ว)");
    expect(m.jobsMirror).not.toHaveBeenCalled();
  });

  it("returns 400 when every file fails to parse", async () => {
    const res = await call(multipartRequest("/api/uploads", [{ name: "bad.xls" }]));
    expect(res.status).toBe(400);
    expect(res.body.failedFiles).toHaveLength(1);
  });

  it("rejects transport file without permission (403) and master files (400)", async () => {
    m.may = { ...m.may, transport: false };
    expect((await call(multipartRequest("/api/uploads", [{ name: "trans.xls" }]))).status).toBe(403);
    expect((await call(multipartRequest("/api/uploads", [{ name: "2026 Booking Report.xlsx" }]))).status).toBe(400);
  });

  it("returns 400 when no files", async () => {
    const res = await call(multipartRequest("/api/uploads", []));
    expect(res.status).toBe(400);
  });
});
