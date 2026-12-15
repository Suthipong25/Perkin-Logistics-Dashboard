import { afterEach, describe, expect, it, vi } from "vitest";
import { itemsToLines } from "@/lib/pdf-text";
import { applyJobSummary, parseJobSummaryText, type FreightRecord } from "@/lib/freight-parser";
import { diffFreightStatus, saveJobSummariesToLatest } from "@/lib/freight-summary-import";

const rec = (jobNo: string, status: string): FreightRecord =>
  ({ jobNo, mode: "SI", jobDate: "", customer: "เดิม", status, openDate: "", daysOpen: 0 }) as unknown as FreightRecord;

describe("itemsToLines (PDF → บรรทัด)", () => {
  it("groups items on the same y into one line, ordered left→right and top→bottom", () => {
    const lines = itemsToLines([
      { str: "Job Complete", x: 120, y: 700.4 },
      { str: "1", x: 10, y: 700 },
      { str: "SI26110028", x: 30, y: 701 },
      { str: "2", x: 10, y: 680 },
      { str: "  ", x: 50, y: 680 },
    ]);
    expect(lines).toEqual(["1 SI26110028 Job Complete", "2"]);
  });

  it("produces lines the JOB SUBMITTED SUMMARY parser understands", () => {
    const text = itemsToLines([
      { str: "12", x: 10, y: 500 },
      { str: "SI26110028", x: 30, y: 500 },
      { str: "Job Complete", x: 90, y: 500 },
      { str: "0.00", x: 160, y: 500 },
      { str: "ลูกค้าทดสอบ CO., LTD.", x: 200, y: 500 },
      { str: "26/11/2026", x: 400, y: 500 },
      { str: "19", x: 460, y: 500 },
    ]).join("\n");
    expect(parseJobSummaryText(text).get("SI26110028")).toEqual({
      status: "Job Complete",
      customer: "ลูกค้าทดสอบ CO., LTD.",
      openDate: "2026-11-26",
      daysOpen: 19,
    });
  });
});

describe("applyJobSummary", () => {
  const summary = new Map([
    ["SI1", { status: "Job Complete", customer: "ใหม่", openDate: "2026-11-01", daysOpen: 10 }],
    ["SI2", { status: "", customer: "", openDate: "", daysOpen: 0 }],
    ["SI9", { status: "Job Control", customer: "x", openDate: "2026-11-02", daysOpen: 3 }],
  ]);

  it("updates status/customer/open date of existing jobs and counts changes", () => {
    const res = applyJobSummary([rec("SI1", "Job Control"), rec("SI2", "Job Control"), rec("SI3", "Job Control")], summary);
    expect(res.records[0]).toMatchObject({ status: "Job Complete", customer: "ใหม่", openDate: "2026-11-01", daysOpen: 10 });
    expect(res).toMatchObject({ matched: 2, changed: 1, unknown: 1 });
  });

  it("keeps the old status when the PDF row has none, and never adds unknown jobs", () => {
    const res = applyJobSummary([rec("SI2", "Job Control")], summary);
    expect(res.records).toHaveLength(1);
    expect(res.records[0]).toMatchObject({ status: "Job Control", customer: "เดิม" });
  });
});

describe("diffFreightStatus", () => {
  it("lists only jobs whose status changed, with old → new", () => {
    const before = [rec("SI1", "Job Control"), rec("SI2", "Job Complete"), rec("SI3", "")];
    const after = [rec("SI1", "Job Complete"), rec("SI2", "Job Complete"), rec("SI3", "Job Control"), rec("SI4", "Job Control")];
    expect(diffFreightStatus(before, after).map((c) => [c.jobNo, c.from, c.to])).toEqual([
      ["SI1", "Job Control", "Job Complete"],
      ["SI3", "", "Job Control"],
    ]);
  });
});

describe("saveJobSummariesToLatest", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("applies PDF statuses to the latest DB data, so jobs added by someone else are kept", async () => {
    // เบราว์เซอร์นี้เปิดไว้ตอนมีแค่ SI1 — ระหว่างนั้นคนอื่นนำเข้า SI2 แล้ว
    const latest = { ok: true, records: [rec("SI1", "Job Control"), rec("SI2", "")], sources: ["report.xls"] };
    const posted: { records: FreightRecord[]; sources: string[] }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { method?: string; body?: string }) => {
        if (init?.method === "POST") {
          posted.push(JSON.parse(String(init.body)));
          return { ok: true, json: async () => ({ ok: true }) };
        }
        return { ok: true, json: async () => latest };
      }),
    );
    const summary = new Map([["SI1", { status: "Job Complete", customer: "", openDate: "", daysOpen: 0 }]]);

    const res = await saveJobSummariesToLatest([summary as never], ["doc (4).pdf"]);

    expect(res.ok).toBe(true);
    expect(posted).toHaveLength(1);
    expect(posted[0].records.map((r) => [r.jobNo, r.status])).toEqual([
      ["SI1", "Job Complete"],
      ["SI2", ""],
    ]);
    expect(posted[0].sources).toEqual(["report.xls", "doc (4).pdf"]);
  });

  it("does not save when the latest data cannot be loaded", async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ ok: false }) }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await saveJobSummariesToLatest([], ["doc.pdf"]);
    expect(res.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
