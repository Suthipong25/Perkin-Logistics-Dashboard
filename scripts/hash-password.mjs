// สร้างค่าสำหรับ env APP_USERS
// ใช้: node scripts/hash-password.mjs <UserID> <Password>
// ผลลัพธ์: <UserID>=<salt>:<hash> — ต่อหลายบัญชีด้วย ; ใน APP_USERS
import { randomBytes, scryptSync } from "crypto";

const [id, password] = process.argv.slice(2);
if (!id || !password) {
  console.error("ใช้: node scripts/hash-password.mjs <UserID> <Password>");
  process.exit(1);
}
const salt = randomBytes(16).toString("hex");
console.log(`${id}=${salt}:${scryptSync(password, salt, 64).toString("hex")}`);
