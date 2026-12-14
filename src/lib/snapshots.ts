/**
 * บันทึกไฟล์สำรองลงดิสก์และปรับ manifest — ใช้ได้เฉพาะ server ที่เก็บไฟล์ถาวรได้ (ไม่ใช่ Vercel)
 */
import crypto from "crypto";
import fs from "fs/promises";
import fsSync from "fs";
import path from "path";
import { SnapshotManifestEntry } from "@/types/dashboard";

const MIN_INTERVAL_MS = 60_000;

export function getBackupsDir(): string {
  const candidates = [
    process.env.BACKUPS_SNAPSHOTS_DIR,
    path.join(process.cwd(), "backups", "snapshots"),
    path.join(process.cwd(), "../backups/snapshots"),
  ].filter(Boolean) as string[];
  return candidates.find((p) => fsSync.existsSync(p)) || path.join(process.cwd(), "backups", "snapshots");
}

export type SaveResult = "saved" | "too_soon";

let queue: Promise<unknown> = Promise.resolve();
let lastSavedAt = 0;

async function readManifest(manifestPath: string): Promise<SnapshotManifestEntry[]> {
  let text: string;
  try {
    text = await fs.readFile(manifestPath, "utf-8");
  } catch (err: any) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
  // manifest เสียให้ error ออกไป ห้ามเขียนทับประวัติเดิม
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error("manifest.json ไม่ใช่รายการ");
  return parsed;
}

const STAMP_RE = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

async function writeSnapshot(
  buffer: Buffer,
  stamp: string,
  counts: { jobs: number; transport: number }
): Promise<SaveResult> {
  if (!STAMP_RE.test(stamp)) throw new Error("รูปแบบ stamp ไม่ถูกต้อง");
  // กันการกดรัวจนดิสก์เต็ม
  if (Date.now() - lastSavedAt < MIN_INTERVAL_MS) return "too_soon";

  const dir = getBackupsDir();
  await fs.mkdir(dir, { recursive: true });
  const manifestPath = path.join(dir, "manifest.json");
  const manifest = await readManifest(manifestPath);

  const filename = `snapshot_${stamp}.xlsx`;
  await fs.writeFile(path.join(dir, filename), buffer, { flag: "wx" });

  const [date, time] = stamp.split("_");
  const [y, m, d] = date.split("-");
  const entry: SnapshotManifestEntry = {
    id: stamp,
    filename,
    timestamp: `${date}T${time.replace(/-/g, ":")}+07:00`,
    displayTime: `${d}/${m}/${y} ${time.replace(/-/g, ":")}`,
    fileSize: buffer.length,
    totalJobs: counts.jobs,
    totalTransport: counts.transport,
    sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
  };

  const tmpPath = `${manifestPath}.tmp.${crypto.randomUUID()}`;
  try {
    await fs.writeFile(tmpPath, JSON.stringify([entry, ...manifest], null, 2), "utf-8");
    await fs.rename(tmpPath, manifestPath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
  lastSavedAt = Date.now();
  return "saved";
}

export function saveSnapshot(
  buffer: Buffer,
  stamp: string,
  counts: { jobs: number; transport: number }
): Promise<SaveResult> {
  const task = queue.then(() => writeSnapshot(buffer, stamp, counts));
  queue = task.catch(() => {});
  return task;
}
