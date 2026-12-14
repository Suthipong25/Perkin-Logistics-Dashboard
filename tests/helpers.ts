/**
 * ตัวช่วยสร้าง request และข้อมูลตัวอย่างสำหรับทดสอบ API route
 * ข้อมูลทั้งหมดเป็นข้อมูลสมมติ ไม่ได้มาจากระบบจริง
 */
import { NextRequest } from "next/server";
import type { JobRecord, TransportRecord } from "@/types/dashboard";

export function jsonRequest(url: string, body: unknown, method = "POST"): NextRequest {
  return new NextRequest(new URL(url, "http://localhost"), {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function multipartRequest(url: string, files: Array<{ name: string; content?: string }>, fields: Record<string, string> = {}): NextRequest {
  const form = new FormData();
  for (const f of files) form.append("files", new File([f.content ?? "x"], f.name));
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  return new NextRequest(new URL(url, "http://localhost"), { method: "POST", body: form });
}

export function makeJob(overrides: Partial<JobRecord> & { jobNo: string }): JobRecord {
  return {
    id: overrides.id ?? `id-${overrides.jobNo}`,
    service: "SEA Import",
    serviceLabel: "SEA Import",
    status: "In Progress",
    statusDetail: "",
    statusRaw: "",
    customer: "ลูกค้าทดสอบ",
    consignee: "",
    bl: "",
    etd: null,
    eta: "2026-11-10",
    jobDate: "2026-11-01",
    draftCustoms: false,
    advanceDoc: false,
    doReleased: false,
    customsFiled: false,
    cleared: false,
    ...overrides,
  } as JobRecord;
}

export function makeTrip(overrides: Partial<TransportRecord> & { tripNo: string }): TransportRecord {
  return {
    status: "Planned",
    customer: "ลูกค้าทดสอบ",
    ...overrides,
  } as unknown as TransportRecord;
}
