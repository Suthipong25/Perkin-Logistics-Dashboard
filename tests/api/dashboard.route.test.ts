/**
 * GET /api/dashboard?include=... — ส่งเฉพาะชุดข้อมูลที่ผู้ใช้มีสิทธิ์
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { canAccessApi } from "@/lib/permissions";

const m = vi.hoisted(() => ({ user: "pui" }));

vi.mock("@/server/repositories", () => ({
  jobsRepository: { list: async () => ({ data: [], dbFailed: false }) },
  transportRepository: { list: async () => ({ data: [{ tripNo: "TS26120001" }], dbFailed: false }) },
  advancesRepository: { list: async () => ({ data: [{ advNo: "AV26120001" }], dbFailed: false }) },
}));
vi.mock("@/lib/api-auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/api-auth")>()),
  requireApiAccess: async () => ({ ok: true, user: m.user }),
}));

import { GET } from "@/app/api/dashboard/route";

const get = async (include: string) => {
  const res = await GET(new NextRequest(`http://localhost/api/dashboard?include=${include}`));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  m.user = "pui";
});

describe("GET /api/dashboard?include=", () => {
  it("returns both datasets to a user with full access", async () => {
    const { status, body } = await get("transport,advances");
    expect(status).toBe(200);
    expect(body.transport).toHaveLength(1);
    expect(body.advances).toHaveLength(1);
  });

  it("never returns a dataset the user has no rights to, even when asked", async () => {
    // csperkin: หน้า jobs / advances / upload เท่านั้น — ไม่มีสิทธิ์ตารางเดินรถหรือภาพรวม
    m.user = "csperkin";
    const { status, body } = await get("transport,advances");
    expect(status).toBe(200);
    expect(body).not.toHaveProperty("transport");
    expect(body.advances).toHaveLength(1);
  });

  it("restricted users may call it (pages load data from it after the first render)", () => {
    expect(canAccessApi("csperkin", "/api/dashboard")).toBe(true);
    expect(canAccessApi("pkoversea", "/api/dashboard")).toBe(true);
  });
});
