import type { FreightDataset } from "@/lib/freight-parser";
import { fetchFreightFromPostgres, replaceFreightInPostgres } from "@/lib/db";
import { getFreight, saveFreight } from "@/lib/data-store";
import { canWriteLocalFiles, hasDatabase, type DataSource } from "./storage";

export type FreightSaveResult =
  | { ok: true; target: DataSource }
  | { ok: false; reason: "db_failed" | "no_storage"; error?: string };

export const freightRepository = {
  /** Supabase (public.freight_jobs) ก่อน ถ้ายังไม่มีตาราง/ข้อมูลใช้ data/freight.json */
  async get(): Promise<{ dataset: FreightDataset; source: DataSource }> {
    const pg = await fetchFreightFromPostgres();
    return pg && pg.records.length > 0 ? { dataset: pg, source: "postgres" } : { dataset: getFreight(), source: "file" };
  },

  /**
   * บันทึกทับทั้งชุด: ลง DB (ถ้ามี) แล้วสำเนาลงไฟล์ (ถ้าเขียนไฟล์ได้)
   * ไม่มี DB = ไฟล์คือที่เก็บจริง จึงโยน error ถ้าเขียนไฟล์ไม่สำเร็จ
   */
  async replace(dataset: FreightDataset): Promise<FreightSaveResult> {
    const hasDb = hasDatabase();
    if (hasDb) {
      const res = await replaceFreightInPostgres(dataset);
      if (!res.success) return { ok: false, reason: "db_failed", error: res.error };
    }

    if (canWriteLocalFiles()) {
      try {
        await saveFreight(dataset);
      } catch (err) {
        if (!hasDb) throw err;
        console.warn("[FREIGHT] local mirror write failed:", err);
      }
    } else if (!hasDb) {
      return { ok: false, reason: "no_storage" };
    }

    return { ok: true, target: hasDb ? "postgres" : "file" };
  },
};
