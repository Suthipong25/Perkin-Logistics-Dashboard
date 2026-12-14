import type { AdvanceRecord } from "@/types/dashboard";
import { fetchAdvancesFromPostgres, upsertAdvancesToPostgres } from "@/lib/db";
import { getAdvances } from "@/lib/data-store";
import { preferDatabase, type ReadResult } from "./storage";

export const advancesRepository = {
  /** สำหรับแสดงผล: ฐานข้อมูลก่อน ถ้าไม่มีใช้ไฟล์ */
  async list(): Promise<ReadResult<AdvanceRecord[]>> {
    return preferDatabase(await fetchAdvancesFromPostgres(), getAdvances);
  },

  /** สำหรับนำเข้าข้อมูล: ต้องเป็นข้อมูลจากฐานข้อมูลเท่านั้น — null = อ่านไม่ได้ ห้ามบันทึกต่อ */
  listFromDatabase(): Promise<AdvanceRecord[] | null> {
    return fetchAdvancesFromPostgres();
  },

  upsert(records: AdvanceRecord[]) {
    return upsertAdvancesToPostgres(records);
  },
};
