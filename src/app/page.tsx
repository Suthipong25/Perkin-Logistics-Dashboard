import { cookies } from "next/headers";
import DashboardClient from "@/components/DashboardClient";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import {
  getJobs,
  getTransport,
  getQuality,
  getQualityAlerts,
  getSnapshots,
  getFreight,
  ADVANCE_ROWS,
} from "@/lib/data-store";
import {
  fetchAdvancesFromPostgres,
  fetchFreightFromPostgres,
  fetchJobsFromPostgres,
  fetchSoaSnapshot,
  fetchTransportFromPostgres,
  getDbPool,
} from "@/lib/db";

export const dynamic = "force-dynamic";

type PageKey =
  | "overview"
  | "jobs"
  | "transport"
  | "advances"
  | "freight"
  | "companies"
  | "soa"
  | "upload"
  | "safety"
  | "activity";

export default async function HomePage({
  searchParams,
}: {
  searchParams?: {
    page?: string;
    job?: string;
    edit?: string;
  };
}) {
  // เปิดหน้า SOA ตรง ๆ: ดึงไปพร้อมข้อมูลอื่นเลย ไม่ต้องรอหน้าโหลดเสร็จแล้วค่อยเรียก /api/soa
  const [pgJobs, pgTransport, pgAdvances, pgFreight, soa] = await Promise.all([
    fetchJobsFromPostgres(),
    fetchTransportFromPostgres(),
    fetchAdvancesFromPostgres(),
    fetchFreightFromPostgres(),
    searchParams?.page === "soa" ? fetchSoaSnapshot() : null,
  ]);

  // ตั้งค่าฐานข้อมูลไว้แต่ดึงไม่ได้ = หน้าเว็บกำลังแสดงข้อมูลสำรองจากไฟล์ ต้องแจ้งผู้ใช้
  const dbUnavailable = Boolean(getDbPool()) && (pgJobs === null || pgTransport === null);

  const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
  const transport = pgTransport && pgTransport.length > 0 ? pgTransport : getTransport();
  const advances = pgAdvances && pgAdvances.length > 0 ? pgAdvances : ADVANCE_ROWS;
  const quality = getQuality();
  const qualityAlerts = getQualityAlerts();
  const snapshots = getSnapshots();
  // Freight: Supabase (public.freight_jobs) ก่อน ถ้ายังไม่มีตาราง/ข้อมูลใช้ data/freight.json
  const freight = pgFreight && pgFreight.records.length > 0 ? pgFreight : getFreight();

  const validPages: PageKey[] = [
    "overview",
    "jobs",
    "transport",
    "advances",
    "freight",
    "companies",
    "soa",
    "upload",
    "safety",
    "activity",
  ];
  const initialPage: PageKey =
    searchParams?.page && validPages.includes(searchParams.page as PageKey)
      ? (searchParams.page as PageKey)
      : "overview";

  return (
    <DashboardClient
      currentUser={(await verifySession(cookies().get(SESSION_COOKIE)?.value)) ?? ""}
      initialSoa={soa?.ok ? soa.snapshot : undefined}
      initialJobs={jobs}
      initialTransport={transport}
      quality={quality}
      initialAdvances={advances}
      initialQualityAlerts={qualityAlerts}
      initialSnapshots={snapshots}
      initialFreight={freight}
      initialPage={initialPage}
      initialJobNo={searchParams?.job}
      initialEdit={searchParams?.edit === "1"}
      dbUnavailable={dbUnavailable}
    />
  );
}
