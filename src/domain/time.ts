/** วันที่และเวลา (เวลาไทย) — ใช้ทั้งฝั่ง client และ server */

/**
 * ตรวจสอบความถูกต้องของ ISO Date String รูปแบบ YYYY-MM-DD
 */
export function isValidIso(iso: string | null | undefined): iso is string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return false;
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

/** วันนี้ตามเวลาไทย YYYY-MM-DD */
export function todayBangkok(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(new Date());
}

export function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}
