import { cookies } from "next/headers";
import DashboardClient from "@/components/DashboardClient";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { PAGE_KEYS, pagesFor, hasFullAccess, type PageKey } from "@/lib/permissions";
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



export default async function HomePage({
  searchParams,
}: {
  searchParams?: {
    page?: string;
    job?: string;
    edit?: string;
  };
}) {
  const currentUser = (await verifySession(cookies().get(SESSION_COOKIE)?.value)) ?? "";
  const allowedPages = pagesFor(currentUser);
  if (allowedPages.length === 0) {
    return (
      <main className="min-h-screen grid place-items-center p-6 text-center text-slate-700">
        <div>
          <p className="text-lg font-bold">บัญชี {currentUser || "นี้"} ยังไม่ได้รับสิทธิ์เข้าหน้าใด</p>
          <p className="mt-1 text-sm text-slate-500">กรุณาติดต่อผู้ดูแลระบบ</p>
          <form action="/api/auth/logout" method="post" className="mt-4">
            <button className="h-9 px-4 rounded-lg border border-slate-300 text-sm font-semibold">ออกจากระบบ</button>
          </form>
        </div>
      </main>
    );
  }
  // ผู้ใช้สิทธิ์จำกัดไม่ต้องดึง (และไม่ส่ง) ข้อมูลของหน้าที่ไม่มีสิทธิ์ไปที่เบราว์เซอร์
  const full = hasFullAccess(currentUser);
  const want = (p: PageKey) => allowedPages.includes(p);

  // เปิดหน้า SOA ตรง ๆ: ดึงไปพร้อมข้อมูลอื่นเลย ไม่ต้องรอหน้าโหลดเสร็จแล้วค่อยเรียก /api/soa
  const [pgJobs, pgTransport, pgAdvances, pgFreight, soa] = await Promise.all([
    fetchJobsFromPostgres(),
    full ? fetchTransportFromPostgres() : Promise.resolve([]),
    want("advances") ? fetchAdvancesFromPostgres() : Promise.resolve([]),
    full ? fetchFreightFromPostgres() : Promise.resolve(null),
    searchParams?.page === "soa" && want("soa") ? fetchSoaSnapshot() : null,
  ]);

  // ตั้งค่าฐานข้อมูลไว้แต่ดึงไม่ได้ = หน้าเว็บกำลังแสดงข้อมูลสำรองจากไฟล์ ต้องแจ้งผู้ใช้
  const dbUnavailable = Boolean(getDbPool()) && (pgJobs === null || pgTransport === null);

  const jobs = pgJobs && pgJobs.length > 0 ? pgJobs : getJobs();
  const transport = !full ? [] : pgTransport && pgTransport.length > 0 ? pgTransport : getTransport();
  const advances = !want("advances") ? [] : pgAdvances && pgAdvances.length > 0 ? pgAdvances : ADVANCE_ROWS;
  const quality = getQuality();
  const qualityAlerts = full ? getQualityAlerts() : undefined;
  const snapshots = full ? getSnapshots() : [];
  // Freight: Supabase (public.freight_jobs) ก่อน ถ้ายังไม่มีตาราง/ข้อมูลใช้ data/freight.json
  const freight = !full ? undefined : pgFreight && pgFreight.records.length > 0 ? pgFreight : getFreight();

  const validPages: readonly PageKey[] = PAGE_KEYS;
  const initialPage: PageKey =
    searchParams?.page && validPages.includes(searchParams.page as PageKey)
      ? (searchParams.page as PageKey)
      : "overview";
  // หน้าที่ขอไม่มีสิทธิ์ → ไปหน้าแรกที่มีสิทธิ์
  const startPage: PageKey = allowedPages.includes(initialPage) ? initialPage : allowedPages[0];

  return (
    <DashboardClient
      currentUser={currentUser}
      allowedPages={allowedPages}
      initialSoa={soa?.ok ? soa.snapshot : undefined}
      initialJobs={jobs}
      initialTransport={transport}
      quality={quality}
      initialAdvances={advances}
      initialQualityAlerts={qualityAlerts}
      initialSnapshots={snapshots}
      initialFreight={freight}
      initialPage={startPage}
      initialJobNo={searchParams?.job}
      initialEdit={searchParams?.edit === "1"}
      dbUnavailable={dbUnavailable}
    />
  );
}
