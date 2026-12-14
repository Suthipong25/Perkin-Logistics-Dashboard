/**
 * Repository layer — route/page เรียกข้อมูลผ่านโมดูลนี้เท่านั้น
 * ไม่ต้องรู้ว่าข้อมูลมาจาก PostgreSQL หรือไฟล์ data/*.json (ดู storage.ts)
 */
export * from "./storage";
export { jobsRepository } from "./jobs-repository";
export { transportRepository } from "./transport-repository";
export { advancesRepository } from "./advances-repository";
export { freightRepository, type FreightSaveResult } from "./freight-repository";
