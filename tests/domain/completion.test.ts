import { describe, expect, it } from "vitest";
import { buildCompletedLog, completedDateOf } from "@/domain/jobs/completion";
import { makeJob } from "../helpers";

describe("closing date (สรุปปิดงานรายวัน)", () => {
  const log = buildCompletedLog([
    // อัปโหลดครั้งแรกวันนี้: ระบบเพิ่งเห็นงานที่ปิดไปนานแล้ว (ไม่มีสถานะก่อนหน้า) → ไม่ใช่การปิดงานวันนี้
    { key: "OLD", stage: "Completed", date: "2026-12-15", from: null },
    // ปิดงานจริงวันนี้: Control → Waiting
    { key: "W", stage: "Waiting", date: "2026-12-15", from: "Control" },
    // Waiting เมื่อวาน แล้ว Complete วันนี้ → วันปิดงานคือเมื่อวาน (นับครั้งเดียว)
    { key: "WC", stage: "Waiting", date: "2026-12-14", from: "Control" },
    { key: "WC", stage: "Completed", date: "2026-12-15", from: "Waiting" },
  ]);

  it("counts a job on the day it really moved into Waiting or Complete", () => {
    const w = makeJob({ id: "W", jobNo: "SHAI1", statusDetail: "Job Waiting" } as never);
    expect(completedDateOf(w, log)).toEqual({ date: "2026-12-15", estimated: false });
    const wc = makeJob({ id: "WC", jobNo: "SHSI1", statusDetail: "Job Complete", status: "Completed" } as never);
    expect(completedDateOf(wc, log)).toEqual({ date: "2026-12-14", estimated: false });
  });

  it("does not count a job on the day it was first uploaded already closed", () => {
    const old = makeJob({ id: "OLD", jobNo: "SHSI2", status: "Completed", statusDetail: "Job Complete", clearDate: "2026-03-02" } as never);
    expect(completedDateOf(old, log)).toEqual({ date: "2026-03-02", estimated: true });
  });

  it("ignores jobs that are not closed yet", () => {
    expect(completedDateOf(makeJob({ id: "C", jobNo: "SHSI3", statusDetail: "Job Control" } as never), log)).toBeNull();
  });
});
