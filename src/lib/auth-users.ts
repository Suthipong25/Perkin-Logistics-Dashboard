/**
 * บัญชีผู้ใช้ — อ่านจาก env APP_USERS (ไม่เก็บรหัสผ่านในโค้ดหรือ git)
 * รูปแบบ: APP_USERS="Pui=<salt>:<hash>;Piano=<salt>:<hash>"
 * สร้างค่าด้วย: node scripts/hash-password.mjs <UserID> <Password>
 * hash = scrypt(password, salt, 64) เป็น hex · ใช้ใน route handler (Node runtime) เท่านั้น
 */
import { scryptSync, timingSafeEqual } from "crypto";

type UserRecord = { id: string; salt: string; hash: Buffer };

function loadUsers(): UserRecord[] {
  return (process.env.APP_USERS || "")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      const eq = entry.indexOf("=");
      const [salt, hash] = entry.slice(eq + 1).split(":");
      if (eq < 1 || !salt || !hash) return [];
      return [{ id: entry.slice(0, eq).trim(), salt, hash: Buffer.from(hash, "hex") }];
    });
}

// ใช้เปรียบเทียบเวลาเมื่อไม่พบ User ID เพื่อไม่ให้เดาได้ว่ามีบัญชีนี้หรือไม่จากเวลาตอบกลับ
const DUMMY = { salt: "0".repeat(32), hash: Buffer.alloc(64) };

/** คืน User ID ตามที่ตั้งไว้ (ตัวพิมพ์ตามต้นฉบับ) เมื่อรหัสผ่านถูก · User ID ไม่สนตัวพิมพ์เล็ก/ใหญ่ */
export function checkCredentials(userId: string, password: string): string | null {
  const user = loadUsers().find((u) => u.id.toLowerCase() === userId.trim().toLowerCase());
  const ref = user ?? DUMMY;
  const got = scryptSync(password, ref.salt, 64);
  const ok = ref.hash.length === got.length && timingSafeEqual(ref.hash, got);
  return user && ok ? user.id : null;
}

export const hasUsers = () => loadUsers().length > 0;
