import { describe, expect, it } from "vitest";
import { datasetsNeededBy, parseIncludeParam, PREFETCH_AFTER_LOAD } from "@/lib/page-data";

describe("page-data (โหลดข้อมูลตามหน้า)", () => {
  it("only overview/transport/upload/advances pages block on deferred datasets", () => {
    expect(datasetsNeededBy("transport")).toEqual(["transport"]);
    expect(datasetsNeededBy("upload")).toEqual(["transport"]);
    expect(datasetsNeededBy("advances")).toEqual(["advances"]);
    // ภาพรวมนับเที่ยวรถในยอดรวม — ห้ามแสดงก่อนมีข้อมูล
    expect(datasetsNeededBy("overview")).toEqual(["transport"]);
    expect(datasetsNeededBy("jobs")).toEqual([]);
    expect(datasetsNeededBy("freight")).toEqual([]);
  });

  it("prefetches transport right after the first page renders (overview needs it)", () => {
    expect(PREFETCH_AFTER_LOAD).toEqual(["transport"]);
  });

  it("parses ?include=, ignoring unknown names; null when absent (full payload)", () => {
    expect(parseIncludeParam(null)).toBeNull();
    expect(parseIncludeParam("advances, transport")).toEqual(["transport", "advances"]);
    expect(parseIncludeParam("jobs,../etc")).toEqual([]);
  });
});
