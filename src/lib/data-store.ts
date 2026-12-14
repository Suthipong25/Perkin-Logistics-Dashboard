import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import type { FreightDataset } from "@/lib/freight-parser";
import {
  JobRecord,
  QualityReport,
  TransportRecord,
  AdvanceRecord,
  QualityAlertsReport,
  SnapshotManifestEntry,
} from "@/types/dashboard";

const DATA_DIR = path.join(process.cwd(), "data");

// Bundled fallbacks for serverless environments (e.g. Vercel) where filesystem pathing may differ
let bundledJobs: JobRecord[] | null = null;
let bundledTransport: TransportRecord[] | null = null;
let bundledAdvances: AdvanceRecord[] | null = null;
let bundledQuality: QualityReport[] | any = null;
let bundledQualityAlerts: QualityAlertsReport | any = null;
let bundledSnapshots: SnapshotManifestEntry[] | null = null;

try {
  const mod = require("../../data/jobs.json");
  bundledJobs = Array.isArray(mod) ? mod : (mod.jobs || []);
} catch {}

try {
  const mod = require("../../data/transport.json");
  bundledTransport = Array.isArray(mod) ? mod : (mod.rows || mod.trips || mod.transport || []);
} catch {}

try {
  const mod = require("../../data/advances.json");
  bundledAdvances = Array.isArray(mod) ? mod : (mod.rows || mod.advances || []);
} catch {}

try {
  bundledQuality = require("../../data/quality.json");
} catch {}

try {
  bundledQualityAlerts = require("../../data/quality_alerts.json");
} catch {}

try {
  bundledSnapshots = require("../../backups/snapshots/manifest.json");
} catch {}

function getDataFilePath(filename: string): string {
  const candidates = [
    path.join(DATA_DIR, filename),
    path.join(process.cwd(), "data", filename),
    path.join(__dirname, "..", "..", "data", filename),
    path.join(__dirname, "..", "..", "..", "data", filename),
    path.resolve(process.cwd(), "data", filename),
    path.resolve("data", filename),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return path.join(DATA_DIR, filename);
}

// In-memory master cache for sub-millisecond responses
let memoryJobsCache: JobRecord[] | null = null;
let lastJobsMtime = 0;

// Async non-blocking save queue & debounce
let saveTimeout: NodeJS.Timeout | null = null;
let isSaving = false;
let pendingSave = false;

export function getJobs(): JobRecord[] {
  const filePath = getDataFilePath("jobs.json");
  try {
    const stats = fs.statSync(filePath);
    if (memoryJobsCache && stats.mtimeMs === lastJobsMtime) {
      return memoryJobsCache;
    }
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    const result: JobRecord[] = Array.isArray(parsed) ? parsed : (parsed.jobs || []);
    memoryJobsCache = result;
    lastJobsMtime = stats.mtimeMs;
    return result;
  } catch {
    return memoryJobsCache || bundledJobs || [];
  }
}

export function invalidateJobsCache(): void {
  memoryJobsCache = null;
  lastJobsMtime = 0;
}

async function persistJobsAsync(): Promise<void> {
  if (isSaving) {
    pendingSave = true;
    return;
  }
  isSaving = true;
  const targetPath = path.join(DATA_DIR, "jobs.json");
  const tmpPath = path.join(DATA_DIR, `jobs.json.tmp.${crypto.randomUUID()}`);
  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    const jobs = memoryJobsCache || getJobs();
    const payload = JSON.stringify({ jobs, generatedAt: new Date().toISOString(), count: jobs.length }, null, 1);

    // Atomic write via temp file
    await fs.promises.writeFile(tmpPath, payload, "utf-8");
    await fs.promises.rename(tmpPath, targetPath);

    // Refresh last mtime
    const stats = await fs.promises.stat(targetPath);
    lastJobsMtime = stats.mtimeMs;
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    console.error("[DATA STORE] Error saving jobs.json async:", err);
  } finally {
    isSaving = false;
    if (pendingSave) {
      pendingSave = false;
      persistJobsAsync();
    }
  }
}

function syncJobToSQLiteAsync(jobNo: string, patch: Partial<JobRecord>): void {
  try {
    const localScript = path.resolve(process.cwd(), "scripts/update_job_sqlite.py");
    const fallbackScript = path.resolve(process.cwd(), "../backend/scripts/update_job_sqlite.py");
    const scriptPath = fs.existsSync(localScript) ? localScript : fallbackScript;
    if (!fs.existsSync(scriptPath)) return;

    const pythonExe = process.env.PYTHON_PATH || "python";
    execFile(pythonExe, [scriptPath, jobNo, JSON.stringify(patch)], () => {});
  } catch {
    // Non-blocking fire-and-forget
  }
}

export function updateJobInMemory(
  jobNo: string,
  patch: Partial<JobRecord>,
  rowId?: string
): JobRecord | null {
  const jobs = getJobs();
  const sameNo = jobs.filter((j) => j.jobNo === jobNo);
  // job_no ซ้ำได้: เลือกด้วย id ถ้าหาไม่เจอจะใช้เลขงานได้เฉพาะเมื่อมีแถวเดียว
  const target =
    sameNo.find((j) => rowId && j.id === rowId) ||
    (sameNo.length === 1 ? sameNo[0] : undefined);
  if (!target) return null;
  const idx = jobs.indexOf(target);

  // 1. Instant in-memory mutation (< 0.1ms)
  jobs[idx] = { ...jobs[idx], ...patch };
  memoryJobsCache = jobs;

  // 2. Async non-blocking debounced dump to jobs.json (100ms coalesce)
  if (saveTimeout) clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    persistJobsAsync();
  }, 100);

  // 3. Background sync to SQLite — สคริปต์อัปเดตด้วย job_no จึงข้ามเมื่อเลขงานซ้ำ
  // (PostgreSQL บันทึกจาก API route แล้วด้วย id ไม่เรียกสคริปต์ Python ซ้ำ)
  if (sameNo.length === 1) syncJobToSQLiteAsync(jobNo, patch);

  return jobs[idx];
}

export function getTransport(): TransportRecord[] {
  const filePath = getDataFilePath("transport.json");
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return parsed.rows || parsed.trips || parsed.transport || [];
  } catch {
    return bundledTransport || [];
  }
}

export function getQuality(): QualityReport {
  const filePath = getDataFilePath("quality.json");
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return bundledQuality || {
      totalJobs: 0,
      byService: {},
      byStatus: {},
      byStatusDetail: {},
      statusRawVariants: [],
      missing: {},
      dateFailures: {},
      rejectedRows: 0,
      duplicateJobNumbers: {},
      transportRows: 0,
      containerBuckets: {},
    };
  }
}

export function getQualityAlerts(): QualityAlertsReport {
  const filePath = getDataFilePath("quality_alerts.json");
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return bundledQualityAlerts || {
      summary: { totalAlerts: 0, dateSwapsCount: 0, crossSheetDupsCount: 0, unlinkedTransportCount: 0, hiddenSheetsCount: 0 },
      dateSwaps: [],
      crossSheetDuplicates: [],
      unlinkedTransport: [],
      hiddenSheets: [],
    };
  }
}

export function getSnapshots(): SnapshotManifestEntry[] {
  try {
    const candidates = [
      process.env.SNAPSHOTS_MANIFEST,
      path.join(process.cwd(), "backups", "snapshots", "manifest.json"),
      path.join(process.cwd(), "../backups/snapshots/manifest.json"),
    ].filter(Boolean) as string[];

    const manifestPath = candidates.find((p) => fs.existsSync(p));
    if (!manifestPath) return bundledSnapshots || [];
    return JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  } catch {
    return bundledSnapshots || [];
  }
}

export function getAdvances(): AdvanceRecord[] {
  const filePath = getDataFilePath("advances.json");
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return parsed.rows || parsed.advances || [];
  } catch {
    return bundledAdvances || [];
  }
}

export const ADVANCE_ROWS: AdvanceRecord[] = getAdvances();

/* ============================================================================
 * AIR / OCEAN FREIGHT (data/freight.json ← scripts/build_freight.ts หรืออัปโหลดในแท็บ)
 * ============================================================================ */
let bundledFreight: FreightDataset | null = null;
try {
  bundledFreight = require("../../data/freight.json");
} catch {}

export function getFreight(): FreightDataset {
  try {
    const raw = fs.readFileSync(getDataFilePath("freight.json"), "utf-8");
    const parsed = JSON.parse(raw) as FreightDataset;
    if (Array.isArray(parsed.records)) return parsed;
  } catch {}
  return bundledFreight ?? { records: [], generatedAt: "", sources: [] };
}

export async function saveFreight(dataset: FreightDataset): Promise<void> {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  const targetPath = path.join(DATA_DIR, "freight.json");
  const tmpPath = path.join(DATA_DIR, `freight.json.tmp.${crypto.randomUUID()}`);
  try {
    await fs.promises.writeFile(tmpPath, JSON.stringify(dataset, null, 1), "utf-8");
    await fs.promises.rename(tmpPath, targetPath);
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}
