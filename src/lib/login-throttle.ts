/**
 * ตัวนับการใส่รหัสผิดสำหรับหน้า Login (เก็บใน memory ต่อ instance ของ server)
 *
 * 2 ชั้น:
 * - ต่อ IP + User ID: ผิดครบ maxIpUserFails → ล็อก (ใช้กับทุกคำขอ)
 * - ต่อ User ID (รวมทุก IP): ผิดครบ maxUserFails → ล็อกเฉพาะคำขอที่ "ไม่มี" device cookie ของ user นั้น
 *   เพื่อกันการเดารหัสแบบกระจาย IP โดยไม่ให้ผู้โจมตีสั่งล็อกเจ้าของบัญชีที่เคยล็อกอินจากเครื่องนี้ได้
 *   (แนวทาง "device cookies" ของ OWASP) · ความผิดจากเครื่องที่เชื่อถือแล้วไม่นับในชั้นนี้
 *
 * เมื่อจำนวน entry เกินเพดาน จะลบเฉพาะ entry ที่หมดอายุหรือยังไม่ถึงขั้นล็อก
 * ห้ามลบ entry ที่กำลังล็อกอยู่ ไม่เช่นนั้นผู้โจมตีจะยิง User ID สุ่มจนรายการล็อกถูกไล่ออกได้
 */

type Entry = { n: number; until: number; max: number };

export interface LoginThrottleOptions {
  maxIpUserFails: number;
  maxUserFails: number;
  windowMs: number;
  maxEntries: number;
}

export function createLoginThrottle(opts: LoginThrottleOptions) {
  const fails = new Map<string, Entry>();

  const ipUserKey = (ip: string, user: string) => `ip|${ip}|${user.toLowerCase()}`;
  const userKey = (user: string) => `user|${user.toLowerCase()}`;
  const isLocked = (e: Entry | undefined, now: number) => Boolean(e && e.n >= e.max && e.until > now);
  const lockedUntil = (e: Entry | undefined, now: number) => (e && isLocked(e, now) ? e.until : 0);

  function prune(now: number) {
    if (fails.size <= opts.maxEntries) return;
    fails.forEach((e, k) => {
      if (e.until <= now) fails.delete(k);
    });
    // Map วนตามลำดับที่ใส่ → ลบตัวที่เก่าที่สุดก่อน แต่ข้ามตัวที่กำลังล็อก
    for (const [k, e] of Array.from(fails)) {
      if (fails.size <= opts.maxEntries) break;
      if (!isLocked(e, now)) fails.delete(k);
    }
  }

  function bump(key: string, max: number, now: number) {
    const prev = fails.get(key);
    const n = prev && prev.until > now ? prev.n + 1 : 1;
    fails.set(key, { n, until: now + opts.windowMs, max });
  }

  return {
    /** คืนเวลา (ms) ที่ยังล็อกอยู่ หรือ 0 ถ้าลองได้ */
    check(ip: string, user: string, trustedDevice: boolean, now = Date.now()): number {
      prune(now);
      return Math.max(
        lockedUntil(fails.get(ipUserKey(ip, user)), now),
        trustedDevice ? 0 : lockedUntil(fails.get(userKey(user)), now)
      );
    },
    recordFailure(ip: string, user: string, trustedDevice: boolean, now = Date.now()): void {
      bump(ipUserKey(ip, user), opts.maxIpUserFails, now);
      if (!trustedDevice) bump(userKey(user), opts.maxUserFails, now);
      prune(now);
    },
    /** ล้างเฉพาะตัวนับของ IP นี้ · ตัวนับรวมของ User ID ปล่อยให้หมดอายุเอง
     *  ไม่เช่นนั้นการล็อกอินสำเร็จของเจ้าของบัญชีจะรีเซ็ตโควตาเดารหัสให้ผู้โจมตี */
    recordSuccess(ip: string, user: string): void {
      fails.delete(ipUserKey(ip, user));
    },
    /** สำหรับทดสอบเท่านั้น */
    size: () => fails.size,
  };
}
