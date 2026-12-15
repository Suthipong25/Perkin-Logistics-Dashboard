import { describe, expect, it } from "vitest";
import { datasetsNeededBy, parseIncludeParam, PREFETCH_AFTER_LOAD } from "@/lib/page-data";

describe("page-data (โหลดข้อมูลตามหน้า)", () => {
  it("only transport/upload/advances pages block on deferred datasets", () => {
    expect(datasetsNeededBy("transport")).toEqual(["transport"]);
    expect(datasetsNeededBy("upload")).toEqual(["transport"]);
    expect(datasetsNeededBy("advances")).toEqual(["advances"]);
    expect(datasetsNeededBy("overview")).toEqual([]);
    expect(datasetsNeededBy("freight")).toEqual([]);
  });

  it("prefetches transport right after the first page renders (overview shows transport KPIs)", () => {
    expect(PREFETCH_AFTER_LOAD).toEqual(["transport"]);
  });

  it("parses ?include=, ignoring unknown names; null when absent (full payload)", () => {
    expect(parseIncludeParam(null)).toBeNull();
    expect(parseIncludeParam("advances, transport")).toEqual(["transport", "advances"]);
    expect(parseIncludeParam("jobs,../etc")).toEqual([]);
  });
});
