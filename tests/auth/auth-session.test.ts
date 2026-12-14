import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDeviceToken, createSession, verifyDeviceToken, verifySession } from "@/lib/auth-session";

// secret สำหรับทดสอบเท่านั้น (ไม่ใช่ค่าจริงใน .env)
const TEST_SECRET = "test-only-secret-0123456789abcdef-0123456789";

beforeEach(() => vi.stubEnv("AUTH_SESSION_SECRET", TEST_SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("session token", () => {
  it("สร้างแล้วตรวจได้ชื่อผู้ใช้เดิม", async () => {
    expect(await verifySession(await createSession("Pui"))).toBe("Pui");
  });

  it("แก้ payload หรือใช้ secret อื่น → ไม่ผ่าน", async () => {
    const token = await createSession("Pui");
    const [body, sig] = token.split(".");
    const forged = btoa(JSON.stringify({ u: "admin", exp: 9_999_999_999 })).replace(/=+$/, "");
    expect(await verifySession(`${forged}.${sig}`)).toBeNull();
    vi.stubEnv("AUTH_SESSION_SECRET", TEST_SECRET + "-other");
    expect(await verifySession(`${body}.${sig}`)).toBeNull();
  });

  it("หมดอายุแล้วไม่ผ่าน", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const token = await createSession("Pui");
    vi.setSystemTime(new Date("2026-01-09T00:00:00Z")); // เกิน 7 วัน
    expect(await verifySession(token)).toBeNull();
  });
});

describe("device token", () => {
  it("ผ่านเฉพาะ user เดียวกัน (ไม่สนตัวพิมพ์)", async () => {
    const token = await createDeviceToken("Pui");
    expect(await verifyDeviceToken(token, "pui")).toBe(true);
    expect(await verifyDeviceToken(token, "PUI")).toBe(true);
    expect(await verifyDeviceToken(token, "other")).toBe(false);
    expect(await verifyDeviceToken(undefined, "pui")).toBe(false);
  });

  it("session token กับ device token ใช้แทนกันไม่ได้", async () => {
    expect(await verifyDeviceToken(await createSession("pui"), "pui")).toBe(false);
    expect(await verifySession(await createDeviceToken("pui"))).toBeNull();
  });
});
