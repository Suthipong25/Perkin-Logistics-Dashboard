/**
 * ส่งการแก้ไขงานกลับไปที่ไฟล์ Excel ต้นทางผ่าน n8n webhook (POST /webhook/job-edit-v031)
 * payload เซ็นด้วย HMAC-SHA256 ใน header X-Signature — ไม่ได้ตั้งค่า env = ไม่ส่ง
 */
import crypto from "crypto";
import type { JobRecord } from "@/types/dashboard";

/** คอลัมน์ในแต่ละชีตของไฟล์ Excel ต้นทาง */
const SHEET_COLUMN_MAP: Record<
  string,
  Record<string, string>
> = {
  "SEA Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "L",
    do: "N",
    customs: "O",
    cleared: "P",
    updateStatus: "X",
    remark: "Y",
  },
  "AIR Import": {
    job: "D",
    status: "C",
    etd: "A",
    eta: "B",
    customer: "E",
    bl: "G",
    draft: "H",
    advance: "J",
    do: "L",
    customs: "M",
    cleared: "N",
    updateStatus: "V",
    remark: "W",
  },
  "Air Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "AIR Export": {
    job: "F",
    status: "E",
    etd: "C",
    eta: "D",
    customer: "G",
    bl: "I",
    draft: "J",
    advance: "N",
    do: "P",
    customs: "Q",
    cleared: "R",
    updateStatus: "Z",
    remark: "AA",
  },
  "SEA Export": {
    job: "G",
    status: "F",
    etd: "D",
    eta: "E",
    customer: "H",
    bl: "J",
    draft: "K",
    advance: "O",
    do: "T",
    customs: "Q",
    cleared: "S",
    updateStatus: "AD",
    remark: "AE",
  },
  Freight: {
    job: "E",
    status: "D",
    etd: "A",
    eta: "B",
    customer: "F",
    updateStatus: "AA",
    remark: "AB",
  },
};

/** ฟิลด์ที่ n8n เขียนกลับลง Excel */
const SYNCED_FIELDS = ["etd", "eta", "draftDate", "customsDate", "doDate", "clearDate", "advanceDate", "updateStatus", "remark"] as const;

/** true = n8n รับแล้ว (HTTP 2xx); ไม่ได้ตั้งค่า / หาคอลัมน์ไม่เจอ / ส่งไม่สำเร็จ = false */
export async function notifyExcelEdit(params: {
  editId: string;
  jobNo: string;
  job: JobRecord;
  patch: Record<string, unknown>;
  expectedVersion: number;
}): Promise<boolean> {
  const { editId, jobNo, job, patch, expectedVersion } = params;
  const sourceSheet = job.sourceSheet || job.service || "SEA Import";
  const sourceRow = job.sourceRow || 2;
  // sourceSheet อาจเป็นชื่อเดือน จึงเลือก map จากประเภทบริการเป็นลำดับถัดไป (ไม่พบ = ไม่ส่ง webhook)
  const cols = SHEET_COLUMN_MAP[sourceSheet] || SHEET_COLUMN_MAP[job.service];

  const url = process.env.N8N_EDIT_WEBHOOK_URL;
  const secret = process.env.WEBHOOK_HMAC_SECRET;
  if (!url || !secret || !cols) return false;

  const rawBody = JSON.stringify({
    editId,
    jobNo,
    sourceSheet,
    sourceRow,
    expectedVersion,
    excelColMap: cols,
    changes: Object.fromEntries(SYNCED_FIELDS.map((k) => [k, patch[k]])),
  });
  const signature = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Signature": signature },
      body: rawBody,
      signal: AbortSignal.timeout(8000),
    });
    return resp.ok;
  } catch {
    return false;
  }
}
