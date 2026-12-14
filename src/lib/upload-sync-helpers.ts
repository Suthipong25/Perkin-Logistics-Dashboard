import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { execFile } from "child_process";
import { JobRecord } from "@/types/dashboard";
import crypto from "crypto";
import { getJobs, getTransport, invalidateJobsCache } from "@/lib/data-store";

/**
 * ค้นหา Path ของ Python script สำหรับรันงานประมวลผลพื้นหลังบนเครื่อง Local
 */
export function resolveScript(name: string): string {
  const local = path.resolve(process.cwd(), "scripts", name);
  if (fsSync.existsSync(local)) return local;
  return path.resolve(process.cwd(), "../backend/scripts", name);
}

/**
 * ค้นหา Path สำหรับจัดเก็บไฟล์ Snapshot สำรองข้อมูล
 */
export function resolveBackupDir(): string {
  const local = path.resolve(process.cwd(), "backups");
  if (fsSync.existsSync(local)) return local;
  const parent = path.resolve(process.cwd(), "../backups");
  if (fsSync.existsSync(parent)) return parent;
  return local;
}


/**
 * อัปเดตข้อมูลงานชิปเมนต์ลงไฟล์ Mirror บนเครื่อง Local (data/jobs.json) พร้อมสำรองข้อมูล snapshot
 */
export async function syncJobsToLocalMirror(
  jobsToUpsert: JobRecord[],
  options?: { fullReplace?: boolean; createSnapshot?: boolean }
): Promise<number> {
  const jobsPath = path.resolve(process.cwd(), "data/jobs.json");
  let mergedLocalJobs: JobRecord[];

  if (options?.fullReplace) {
    mergedLocalJobs = jobsToUpsert;
  } else {
    const existingLocal = getJobs();
    const byKey = new Map<string, number>();
    mergedLocalJobs = [...existingLocal];

    mergedLocalJobs.forEach((j, idx) => {
      if (j.id) byKey.set(`ID:${j.id}`, idx);
      if (j.jobNo) byKey.set(`NO:${j.jobNo.trim().toUpperCase()}`, idx);
    });

    for (const dj of jobsToUpsert) {
      const idxById = dj.id ? byKey.get(`ID:${dj.id}`) : undefined;
      const idxByNo = dj.jobNo
        ? byKey.get(`NO:${dj.jobNo.trim().toUpperCase()}`)
        : undefined;
      const targetIdx = idxById ?? idxByNo;

      if (targetIdx !== undefined) {
        mergedLocalJobs[targetIdx] = dj;
      } else {
        mergedLocalJobs.push(dj);
      }
    }
  }

  if (options?.createSnapshot) {
    const backupDir = resolveBackupDir();
    await fs.mkdir(backupDir, { recursive: true }).catch(() => {});
    const backupPath = path.join(
      backupDir,
      `snapshot_${Date.now()}_jobs_applied.json`
    );
    await fs.copyFile(jobsPath, backupPath).catch(() => {});
  }

  await fs.mkdir(path.dirname(jobsPath), { recursive: true }).catch(() => {});
  const tmpPath = path.resolve(
    process.cwd(),
    `data/jobs.json.tmp.${crypto.randomUUID()}`
  );
  try {
    await fs.writeFile(tmpPath, JSON.stringify(mergedLocalJobs, null, 1), "utf-8");
    await fs.rename(tmpPath, jobsPath);
    invalidateJobsCache();
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  // Trigger SQLite local sync if available
  const sqliteScript = resolveScript("sqlite_db.py");
  const pythonExe = process.env.PYTHON_PATH || "python";
  if (fsSync.existsSync(sqliteScript)) {
    execFile(pythonExe, [sqliteScript], () => {});
  }

  return mergedLocalJobs.length;
}

/**
 * อัปเดตข้อมูลเที่ยวรถลงไฟล์ Mirror บนเครื่อง Local (data/transport.json) พร้อมสำรองข้อมูล snapshot
 */
export async function syncTransportToLocalMirror(
  tripsToUpsert: any[],
  options?: { createSnapshot?: boolean }
): Promise<void> {
  const transportPath = path.resolve(process.cwd(), "data/transport.json");
  const existingTrans = getTransport();
  const transMap = new Map<string, any>();

  existingTrans.forEach((t) => {
    const k = (t.tripNo || t.transportNo || "").trim().toUpperCase();
    if (k) transMap.set(k, { ...t });
  });

  for (const t of tripsToUpsert) {
    const k = (t.tripNo || t.transportNo || "").trim().toUpperCase();
    if (!k) continue;
    const ex = transMap.get(k);
    if (ex) {
      // คงค่าเดิมที่ไม่ว่างไว้ และไม่ทับสถานะ 'ยกเลิก' (ตรงกับ COALESCE(NULLIF(...)) ใน Postgres)
      for (const [field, val] of Object.entries(t)) {
        if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
          continue;
        }
        if (field === "status" && String(ex.status || "").trim() === "ยกเลิก") {
          continue;
        }
        ex[field] = val;
      }
    } else {
      transMap.set(k, { ...t });
    }
  }

  const mergedTransport = Array.from(transMap.values());

  if (options?.createSnapshot) {
    const backupDir = resolveBackupDir();
    await fs.mkdir(backupDir, { recursive: true }).catch(() => {});
    const backupPath = path.join(
      backupDir,
      `snapshot_${Date.now()}_transport_applied.json`
    );
    await fs.copyFile(transportPath, backupPath).catch(() => {});
  }

  await fs.mkdir(path.dirname(transportPath), { recursive: true }).catch(() => {});
  const tmpPath = path.resolve(
    process.cwd(),
    `data/transport.json.tmp.${crypto.randomUUID()}`
  );
  try {
    await fs.writeFile(tmpPath, JSON.stringify(mergedTransport, null, 2), "utf-8");
    await fs.rename(tmpPath, transportPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }

  // Trigger SQLite local sync if available
  const sqliteScript = resolveScript("sqlite_db.py");
  const pythonExe = process.env.PYTHON_PATH || "python";
  if (fsSync.existsSync(sqliteScript)) {
    execFile(pythonExe, [sqliteScript], () => {});
  }
}
