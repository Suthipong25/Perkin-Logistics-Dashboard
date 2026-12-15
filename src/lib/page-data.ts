/**
 * ข้อมูลชุดใหญ่ที่โหลดทีหลังได้ (ไม่ต้องฝังใน HTML ตอนเปิดหน้าแรก)
 * งานและ Freight ใช้แทบทุกหน้า จึงส่งมากับหน้าเสมอ — เที่ยวรถและเงินทดรองจ่ายใช้เฉพาะบางหน้า
 */
import type { PageKey } from "@/lib/permissions";

export type DeferrableDataset = "transport" | "advances";
export const DEFERRABLE_DATASETS: readonly DeferrableDataset[] = ["transport", "advances"];

/**
 * หน้าที่แสดงไม่ได้จนกว่าจะมีข้อมูลชุดนั้น
 * ภาพรวม: KPI / ยอดรวม / กราฟ นับเที่ยวรถด้วย — ถ้าแสดงก่อนมีข้อมูลจะเห็นยอดผิด (Transport 0)
 */
const PAGE_NEEDS: Partial<Record<PageKey, readonly DeferrableDataset[]>> = {
  overview: ["transport"],
  transport: ["transport"],
  upload: ["transport"],
  advances: ["advances"],
};

/** ข้อมูลที่หน้านี้ต้องมีก่อนแสดง */
export function datasetsNeededBy(page: PageKey): readonly DeferrableDataset[] {
  return PAGE_NEEDS[page] ?? [];
}

/**
 * ข้อมูลที่โหลดเบื้องหลังทันทีหลังหน้าแรกแสดง (ไม่ต้องรอผู้ใช้เปิดหน้า)
 * เที่ยวรถ: หน้าภาพรวม (หน้าที่เปิดบ่อยสุด) ต้องใช้ จึงดึงต่อทันทีเมื่อเปิดหน้าอื่นก่อน · เงินทดรองจ่าย: ดึงเมื่อเปิดหน้านั้น
 */
export const PREFETCH_AFTER_LOAD: readonly DeferrableDataset[] = ["transport"];

/** แยกค่า ?include=transport,advances ของ /api/dashboard (ค่าที่ไม่รู้จักถูกข้าม) */
export function parseIncludeParam(raw: string | null): DeferrableDataset[] | null {
  if (raw === null) return null;
  const wanted = raw.split(",").map((s) => s.trim());
  return DEFERRABLE_DATASETS.filter((d) => wanted.includes(d));
}
