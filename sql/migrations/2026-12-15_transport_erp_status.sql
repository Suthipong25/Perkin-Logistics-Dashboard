-- สถานะเที่ยวรถใน ERP จาก JOB SUBMITTED SUMMARY แผนก TRUCK (.pdf)
-- Dashboard ใช้คอลัมน์นี้ตัดสินสถานะเที่ยวรถก่อนกฎเลข INV / วันส่ง (src/domain/transport/trip-status.ts)
-- แอปเพิ่มคอลัมน์นี้เองตอนเชื่อมต่อครั้งแรก (ensureTransportColumns ใน src/lib/db.ts) — ไฟล์นี้ไว้รันเองล่วงหน้าได้
-- คอลัมน์ว่างได้และไม่มีค่าเริ่มต้น: เพิ่มได้ทันทีโดยไม่ต้องเขียนข้อมูลเดิมใหม่
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS erp_status TEXT;
