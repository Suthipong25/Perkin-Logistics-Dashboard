import { describe, expect, it } from "vitest";
import { createLoginThrottle } from "@/lib/login-throttle";

const MIN = 60 * 1000;
const opts = { maxIpUserFails: 5, maxUserFails: 10, windowMs: 10 * MIN, maxEntries: 50 };
const T0 = 1_000_000_000_000;

function failTimes(t: ReturnType<typeof createLoginThrottle>, n: number, ip: string, user: string, trusted = false, now = T0) {
  for (let i = 0; i < n; i++) t.recordFailure(ip, user, trusted, now);
}

describe("login throttle: ล็อกต่อ IP + User ID", () => {
  it("ผิด 4 ครั้งยังลองได้ ผิดครบ 5 ครั้งล็อกจนหมดหน้าต่างเวลา", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 4, "1.1.1.1", "pui");
    expect(t.check("1.1.1.1", "pui", false, T0)).toBe(0);
    t.recordFailure("1.1.1.1", "pui", false, T0);
    expect(t.check("1.1.1.1", "pui", false, T0)).toBe(T0 + 10 * MIN);
    expect(t.check("1.1.1.1", "pui", false, T0 + 10 * MIN)).toBe(0); // หมดเวลาแล้วปลดล็อก
  });

  it("ล็อกนี้ใช้กับเครื่องที่มี device cookie ด้วย", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 5, "1.1.1.1", "pui", true);
    expect(t.check("1.1.1.1", "pui", true, T0)).toBeGreaterThan(T0);
  });

  it("ไม่สนตัวพิมพ์ของ User ID และไม่กระทบ IP อื่น", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 5, "1.1.1.1", "PUI");
    expect(t.check("1.1.1.1", "pui", false, T0)).toBeGreaterThan(T0);
    expect(t.check("2.2.2.2", "pui", false, T0)).toBe(0);
  });

  it("ผิดห่างกันเกินหน้าต่างเวลา ตัวนับเริ่มใหม่", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 4, "1.1.1.1", "pui", false, T0);
    t.recordFailure("1.1.1.1", "pui", false, T0 + 11 * MIN);
    expect(t.check("1.1.1.1", "pui", false, T0 + 11 * MIN)).toBe(0);
  });
});

describe("login throttle: ล็อกรวมต่อ User ID (เดารหัสกระจาย IP)", () => {
  it("ผิดรวม 10 ครั้งจาก 10 IP → ล็อกเครื่องที่ไม่มี device cookie แม้มาจาก IP ใหม่", () => {
    const t = createLoginThrottle(opts);
    for (let i = 0; i < 10; i++) t.recordFailure(`10.0.0.${i}`, "pui", false, T0);
    expect(t.check("9.9.9.9", "pui", false, T0)).toBe(T0 + 10 * MIN);
  });

  it("เจ้าของบัญชีที่มี device cookie ไม่โดนล็อกรวม → ผู้โจมตีสั่งล็อกบัญชีคนอื่นไม่ได้", () => {
    const t = createLoginThrottle(opts);
    for (let i = 0; i < 10; i++) t.recordFailure(`10.0.0.${i}`, "pui", false, T0);
    expect(t.check("9.9.9.9", "pui", true, T0)).toBe(0);
  });

  it("รหัสผิดจากเครื่องที่เชื่อถือแล้วไม่นับในตัวนับรวม", () => {
    const t = createLoginThrottle(opts);
    for (let i = 0; i < 10; i++) t.recordFailure(`10.0.0.${i}`, "pui", true, T0);
    expect(t.check("9.9.9.9", "pui", false, T0)).toBe(0);
  });

  it("ล็อกอินสำเร็จล้างเฉพาะตัวนับของ IP นั้น ไม่รีเซ็ตโควตาเดารหัสรวม", () => {
    const t = createLoginThrottle(opts);
    for (let i = 0; i < 9; i++) t.recordFailure(`10.0.0.${i}`, "pui", false, T0);
    failTimes(t, 4, "1.1.1.1", "pui", true);
    t.recordSuccess("1.1.1.1", "pui");
    t.recordFailure("1.1.1.1", "pui", true, T0); // ตัวนับ IP เริ่มใหม่ = 1
    expect(t.check("1.1.1.1", "pui", true, T0)).toBe(0);
    t.recordFailure("10.0.0.99", "pui", false, T0); // ครั้งที่ 10 ของตัวนับรวม
    expect(t.check("8.8.8.8", "pui", false, T0)).toBeGreaterThan(T0);
  });
});

describe("login throttle: จำกัดขนาดหน่วยความจำ", () => {
  it("ยิง User ID สุ่มจนเกินเพดาน → entry ที่กำลังล็อกไม่ถูกไล่ออก", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 5, "1.1.1.1", "pui"); // ล็อกก่อน (เป็น entry เก่าที่สุดใน Map)
    for (let i = 0; i < 200; i++) t.recordFailure("6.6.6.6", `random${i}`, false, T0);
    expect(t.check("1.1.1.1", "pui", false, T0)).toBeGreaterThan(T0);
  });

  it("entry ที่ยังไม่ล็อกถูกตัดออกจนไม่เกินเพดาน", () => {
    const t = createLoginThrottle(opts);
    for (let i = 0; i < 200; i++) t.recordFailure("6.6.6.6", `random${i}`, false, T0);
    expect(t.size()).toBeLessThanOrEqual(opts.maxEntries);
  });

  it("entry ที่หมดอายุถูกล้างเมื่อเกินเพดาน", () => {
    const t = createLoginThrottle(opts);
    failTimes(t, 5, "1.1.1.1", "pui", false, T0);
    for (let i = 0; i < 60; i++) t.recordFailure("6.6.6.6", `r${i}`, false, T0 + 20 * MIN);
    expect(t.check("1.1.1.1", "pui", false, T0 + 20 * MIN)).toBe(0);
    expect(t.size()).toBeLessThanOrEqual(opts.maxEntries);
  });
});
