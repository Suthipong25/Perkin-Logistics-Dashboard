import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { hasFullAccess } from "@/lib/permissions";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs";
import {
  getJobs,
  getTransport,
  getQuality,
  getQualityAlerts,
  getSnapshots,
  ADVANCE_ROWS,
} from "@/lib/data-store";
import { fetchAdvancesFromPostgres, fetchJobsFromPostgres, fetchTransportFromPostgres, getDbPool } from "@/lib/db";
import { resolveScript } from "@/lib/upload-sync-helpers";

const execFileAsync = promisify(execFile);
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const pythonExe = process.env.PYTHON_PATH || "python";

    // 1. Pull fresh data from PostgreSQL if on a system with Python & scripts
    const pgSyncScript = resolveScript("sync_from_postgres.py");
    if (
      fs.existsSync(pgSyncScript) &&
      (process.env.PGPASSWORD || process.env.DATABASE_URL)
    ) {
      try {
        await execFileAsync(pythonExe, [pgSyncScript]);
        console.log("[SYNC] Pulled latest data via Python script.");
      } catch (pgErr) {
        console.warn("Python Postgres sync warning:", pgErr);
      }
    }

    // 2. Fetch directly from Postgres (works seamlessly on Vercel Node.js runtime)
    const pgJobs = await fetchJobsFromPostgres();
    const pgTransport = await fetchTransportFromPostgres();
    const pgAdvances = await fetchAdvancesFromPostgres();

    if (getDbPool() && (pgJobs === null || pgTransport === null)) {
      throw new Error("Database unavailable");
    }

    const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
    const transport =
      pgTransport && pgTransport.length > 0 ? pgTransport : getTransport();

    const advances = pgAdvances && pgAdvances.length > 0 ? pgAdvances : ADVANCE_ROWS;
    // ผู้ใช้สิทธิ์จำกัด (เช่น CSPerkin) ได้เฉพาะงานชิปเมนต์และเงินทดรองจ่าย
    const full = hasFullAccess(await verifySession(cookies().get(SESSION_COOKIE)?.value));
    const payload = full
      ? {
          ok: true,
          source: "Local Master Database",
          totalJobs: jobs.length,
          totalTransport: transport.length,
          jobs,
          transport,
          quality: getQuality(),
          qualityAlerts: getQualityAlerts(),
          snapshots: getSnapshots(),
          advances,
          timestamp: new Date().toISOString(),
        }
      : {
          ok: true,
          source: "Local Master Database",
          totalJobs: jobs.length,
          jobs,
          advances,
          timestamp: new Date().toISOString(),
        };

    return NextResponse.json(
      payload,
      {
        headers: {
          "Cache-Control":
            "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
          Pragma: "no-cache",
          Expires: "0",
        },
      }
    );
  } catch (error: any) {
    console.error("Live SharePoint sync failed:", error);
    // ต้องตอบ status 500 เพื่อไม่ให้หน้าเว็บเข้าใจว่าซิงก์สำเร็จ
    return NextResponse.json(
      { ok: false, error: "Sync failed" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function GET() {
  return POST();
}
