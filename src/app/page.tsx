import { cookies } from "next/headers";
import DashboardClient from "@/components/DashboardClient";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { PAGE_KEYS, pagesFor, dataAccess, type PageKey } from "@/lib/permissions";
import { getQuality, getQualityAlerts, getSnapshots } from "@/lib/data-store";
import { fetchSoaSnapshot } from "@/lib/db";
import {
  advancesRepository,
  freightRepository,
  jobsRepository,
  transportRepository,
} from "@/server/repositories";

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
  const may = dataAccess(currentUser);

  // เปิดหน้า SOA ตรง ๆ: ดึงไปพร้อมข้อมูลอื่นเลย ไม่ต้องรอหน้าโหลดเสร็จแล้วค่อยเรียก /api/soa
  const [jobsRes, transportRes, advancesRes, freightRes, soa] = await Promise.all([
    jobsRepository.list(),
    may.transport ? transportRepository.list() : null,
    may.advances ? advancesRepository.list() : null,
    may.freight ? freightRepository.get() : null,
    searchParams?.page === "soa" && may.soa ? fetchSoaSnapshot() : null,
  ]);

  // ตั้งค่าฐานข้อมูลไว้แต่ดึงไม่ได้ = หน้าเว็บกำลังแสดงข้อมูลสำรองจากไฟล์ ต้องแจ้งผู้ใช้
  const dbUnavailable = jobsRes.dbFailed || Boolean(transportRes?.dbFailed);

  const jobs = jobsRes.data;
  const transport = transportRes?.data ?? [];
  const advances = advancesRes?.data ?? [];
  const quality = getQuality();
  const qualityAlerts = may.safety ? getQualityAlerts() : undefined;
  const snapshots = may.safety ? getSnapshots() : [];
  const freight = freightRes?.dataset;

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
