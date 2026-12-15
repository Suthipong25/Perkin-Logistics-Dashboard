import { Suspense } from "react";
import { cookies } from "next/headers";
import DashboardClient from "@/components/DashboardClient";
import { DashboardSkeleton } from "@/components/dashboard/Skeleton";
import { SESSION_COOKIE, verifySession } from "@/lib/auth-session";
import { PAGE_KEYS, pagesFor, dataAccess, type PageKey } from "@/lib/permissions";
import { getQuality, getQualityAlerts, getSnapshots } from "@/lib/data-store";
import { fetchSoaSnapshot } from "@/lib/db";
import { datasetsNeededBy, type DeferrableDataset } from "@/lib/page-data";
import {
  advancesRepository,
  freightRepository,
  jobsRepository,
  transportRepository,
} from "@/server/repositories";

export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string;
  job?: string;
  edit?: string;
};

export default async function HomePage({ searchParams }: { searchParams?: SearchParams }) {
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

  const validPages: readonly PageKey[] = PAGE_KEYS;
  const initialPage: PageKey =
    searchParams?.page && validPages.includes(searchParams.page as PageKey)
      ? (searchParams.page as PageKey)
      : "overview";
  // หน้าที่ขอไม่มีสิทธิ์ → ไปหน้าแรกที่มีสิทธิ์
  const startPage: PageKey = allowedPages.includes(initialPage) ? initialPage : allowedPages[0];

  // ส่งโครงหน้า (skeleton) ไปให้เบราว์เซอร์ทันที แล้วค่อยแทนด้วยข้อมูลจริงเมื่อดึงจาก DB เสร็จ (streaming)
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardData
        currentUser={currentUser}
        allowedPages={allowedPages}
        startPage={startPage}
        searchParams={searchParams}
      />
    </Suspense>
  );
}

async function DashboardData({
  currentUser,
  allowedPages,
  startPage,
  searchParams,
}: {
  currentUser: string;
  allowedPages: readonly PageKey[];
  startPage: PageKey;
  searchParams?: SearchParams;
}) {
  // ผู้ใช้สิทธิ์จำกัดไม่ต้องดึง (และไม่ส่ง) ข้อมูลของหน้าที่ไม่มีสิทธิ์ไปที่เบราว์เซอร์
  const may = dataAccess(currentUser);

  // เที่ยวรถ / เงินทดรองจ่ายเป็นข้อมูลชุดใหญ่ — ฝังมากับ HTML เฉพาะเมื่อหน้าแรกต้องใช้
  // ที่เหลือหน้าเว็บดึงผ่าน /api/dashboard?include=... หลังแสดงผลแล้ว (ดู src/lib/page-data.ts)
  const needed = datasetsNeededBy(startPage);
  const loadTransport = may.transport && needed.includes("transport");
  const loadAdvances = may.advances && needed.includes("advances");
  const deferredData: DeferrableDataset[] = [
    ...(may.transport && !loadTransport ? (["transport"] as const) : []),
    ...(may.advances && !loadAdvances ? (["advances"] as const) : []),
  ];

  // เปิดหน้า SOA ตรง ๆ: ดึงไปพร้อมข้อมูลอื่นเลย ไม่ต้องรอหน้าโหลดเสร็จแล้วค่อยเรียก /api/soa
  const [jobsRes, transportRes, advancesRes, freightRes, soa] = await Promise.all([
    jobsRepository.list(),
    loadTransport ? transportRepository.list() : null,
    loadAdvances ? advancesRepository.list() : null,
    may.freight ? freightRepository.get() : null,
    searchParams?.page === "soa" && may.soa ? fetchSoaSnapshot() : null,
  ]);

  // ตั้งค่าฐานข้อมูลไว้แต่ดึงไม่ได้ = หน้าเว็บกำลังแสดงข้อมูลสำรองจากไฟล์ ต้องแจ้งผู้ใช้
  const dbUnavailable = jobsRes.dbFailed || Boolean(transportRes?.dbFailed);

  return (
    <DashboardClient
      currentUser={currentUser}
      allowedPages={allowedPages}
      initialSoa={soa?.ok ? soa.snapshot : undefined}
      initialJobs={jobsRes.data}
      initialTransport={transportRes?.data ?? []}
      quality={getQuality()}
      initialAdvances={advancesRes?.data ?? []}
      initialQualityAlerts={may.safety ? getQualityAlerts() : undefined}
      initialSnapshots={may.safety ? getSnapshots() : []}
      initialFreight={freightRes?.dataset}
      initialPage={startPage}
      initialJobNo={searchParams?.job}
      initialEdit={searchParams?.edit === "1"}
      dbUnavailable={dbUnavailable}
      deferredData={deferredData}
    />
  );
}
