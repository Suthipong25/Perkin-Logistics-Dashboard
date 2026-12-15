import { afterEach, describe, expect, it, vi } from "vitest";
import {
  jobsStatusSignature,
  loadStageLog,
  resetStageLogCache,
} from "@/components/dashboard/overview/useDailyComplete";
import { makeJob } from "../helpers";

const okResponse = (entries: unknown[]) => ({ ok: true, json: async () => ({ ok: true, entries }) });

afterEach(() => {
  resetStageLogCache();
  vi.unstubAllGlobals();
});

describe("jobsStatusSignature", () => {
  it("is equal for a new array with the same statuses and changes when a status changes", () => {
    const a = [makeJob({ id: "1", jobNo: "J1", statusRaw: "Job Control" }), makeJob({ id: "2", jobNo: "J2", statusRaw: "Job Booking" })];
    const sameCopy = a.map((j) => ({ ...j }));
    expect(jobsStatusSignature(sameCopy)).toBe(jobsStatusSignature(a));
    const changed = [a[0], { ...a[1], statusRaw: "Job Control" }];
    expect(jobsStatusSignature(changed)).not.toBe(jobsStatusSignature(a));
  });
});

describe("loadStageLog", () => {
  it("shares one request for the same signature (page switches, two views)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse([{ key: "a" }]));
    vi.stubGlobal("fetch", fetchMock);
    const [x, y] = await Promise.all([loadStageLog("s1"), loadStageLog("s1")]);
    await loadStageLog("s1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(x).toBe(y);
  });

  it("refetches when the signature changes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    await loadStageLog("s1");
    await loadStageLog("s2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache a failed request", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce(okResponse([{ key: "b" }]));
    vi.stubGlobal("fetch", fetchMock);
    await expect(loadStageLog("s1")).rejects.toThrow("HTTP 500");
    await expect(loadStageLog("s1")).resolves.toEqual([{ key: "b" }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
