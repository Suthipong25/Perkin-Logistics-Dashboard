/**
 * สิทธิ์การเข้าถึงหน้าและ API ต่อผู้ใช้ (User ID ตาม APP_USERS · ไม่สนตัวพิมพ์เล็ก/ใหญ่)
 * ไม่มีชื่อในตารางนี้ = ไม่มีสิทธิ์เข้าหน้าใดเลย (เพิ่มผู้ใช้ใหม่ต้องเพิ่มที่นี่ด้วย)
 * ใช้ได้ทั้ง middleware (Edge), server component และ client
 */

export const PAGE_KEYS = [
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
] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

interface Access {
  pages: readonly PageKey[];
  /** "all" = เรียกได้ทุก API · ไม่เช่นนั้นเรียกได้เฉพาะ path ที่ขึ้นต้นด้วยค่าในรายการ */
  api: "all" | readonly string[];
}

const FULL: Access = { pages: PAGE_KEYS, api: "all" };

const USER_ACCESS: Record<string, Access> = {
  pui: FULL,
  piano: FULL,
  toom: FULL,
  csperkin: {
    pages: ["overview", "jobs", "advances", "freight", "upload", "safety"],
    api: [
      "/api/jobs/", // ทะเบียนชิปเมนต์ (เปิด/แก้ใน Drawer)
      "/api/advances", // เงินทดรองจ่าย (อัปโหลด Advance Report)
      "/api/sync", // ปุ่มรีเฟรช (ตัดข้อมูลที่ไม่มีสิทธิ์ออก)
      "/api/stage-log", // ภาพรวม
      "/api/freight", // AIR/OCEAN FREIGHT
      "/api/uploads", // นำเข้าไฟล์ FWD
      "/api/backups", // สำรองและกู้คืน
    ],
  },
};

const NONE: Access = { pages: [], api: [] };

const accessOf = (user: string | null | undefined): Access =>
  (user && USER_ACCESS[user.trim().toLowerCase()]) || NONE;

export const pagesFor = (user: string | null | undefined): PageKey[] => [...accessOf(user).pages];

export const canAccessPage = (user: string | null | undefined, page: string) =>
  (accessOf(user).pages as readonly string[]).includes(page);

export const hasFullAccess = (user: string | null | undefined) => accessOf(user).api === "all";

/** ชุดข้อมูลที่ส่งไปเบราว์เซอร์ได้ ตามหน้าที่มีสิทธิ์ */
export function dataAccess(user: string | null | undefined) {
  const can = (...p: PageKey[]) => p.some((k) => canAccessPage(user, k));
  return {
    transport: can("transport", "overview", "upload"),
    advances: can("advances"),
    freight: can("freight"),
    soa: can("soa"),
    /** qualityAlerts + snapshots */
    safety: can("safety"),
  };
}

export function canAccessApi(user: string | null | undefined, pathname: string): boolean {
  const { api } = accessOf(user);
  if (api === "all") return true;
  return api.some((p) => pathname === p.replace(/\/$/, "") || pathname.startsWith(p));
}
