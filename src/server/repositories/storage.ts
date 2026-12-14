/**
 * นโยบายเลือกแหล่งเก็บข้อมูล (Storage Policy) — จุดเดียวในระบบที่ตัดสินว่า
 * "อ่าน/เขียนที่ PostgreSQL หรือไฟล์ data/*.json"
 *
 * กติกา:
 * - อ่าน: ใช้ PostgreSQL ก่อน ถ้าได้รายการว่างหรืออ่านไม่ได้ ใช้ไฟล์สำรอง (dbFailed บอกว่าอ่านไม่ได้จริง)
 * - เขียน: ถ้าอยู่บน Vercel หรือตั้งค่าฐานข้อมูลไว้ การเขียน DB ล้มเหลว = บันทึกไม่สำเร็จ
 * - ไฟล์ในเครื่องเขียนได้เฉพาะตอนไม่ได้รันบน Vercel (filesystem ของ Vercel เป็น read-only)
 */
import { getDbPool } from "@/lib/db";

export type DataSource = "postgres" | "file";

export interface ReadResult<T> {
  data: T;
  source: DataSource;
  /** ตั้งค่าฐานข้อมูลไว้แต่อ่านไม่ได้ — data ที่ได้เป็นข้อมูลสำรองจากไฟล์ */
  dbFailed: boolean;
}

export const isVercel = (): boolean => Boolean(process.env.VERCEL);

export const hasDatabase = (): boolean => getDbPool() !== null;

/** เขียน DB ไม่สำเร็จแล้วต้องตอบ error (ห้ามถือว่าบันทึกไฟล์อย่างเดียวพอ) */
export const isDbRequired = (): boolean => isVercel() || hasDatabase();

export const canWriteLocalFiles = (): boolean => !isVercel();

/**
 * ผลจาก Postgres: null = อ่านไม่ได้/ไม่ได้ตั้งค่า, [] = ยังไม่มีข้อมูล
 * ทั้งสองกรณีใช้ไฟล์สำรองแทน
 */
export function preferDatabase<T>(fromDb: T[] | null, fromFile: () => T[]): ReadResult<T[]> {
  if (fromDb && fromDb.length > 0) {
    return { data: fromDb, source: "postgres", dbFailed: false };
  }
  return { data: fromFile(), source: "file", dbFailed: fromDb === null && hasDatabase() };
}

/** เขียนสำเนาลงไฟล์ในเครื่อง — ไฟล์เป็นแค่ mirror ล้มเหลวได้โดยไม่ทำให้คำขอล้มเหลว */
export async function mirrorToLocalFile(label: string, write: () => Promise<unknown>): Promise<void> {
  if (!canWriteLocalFiles()) return;
  try {
    await write();
  } catch (err) {
    console.warn(`[REPO] local ${label} mirror warning:`, err);
  }
}
