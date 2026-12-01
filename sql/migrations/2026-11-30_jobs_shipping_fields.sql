-- เพิ่มคอลัมน์ข้อมูลขนส่งใน public.jobs (เพิ่มอย่างเดียว ไม่แก้ข้อมูลเดิม รันซ้ำได้)
-- วิธีใช้: รันใน Supabase SQL Editor หลังสำรองข้อมูลแล้ว
-- โค้ดใช้งานได้ทั้งก่อนและหลังรัน และจะเห็นคอลัมน์ใหม่ภายในประมาณ 1 นาทีโดยไม่ต้อง redeploy

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS vessel TEXT,
  ADD COLUMN IF NOT EXISTS feeder TEXT,
  ADD COLUMN IF NOT EXISTS carrier TEXT,
  ADD COLUMN IF NOT EXISTS flight_no TEXT,
  ADD COLUMN IF NOT EXISTS flight_time TEXT,
  ADD COLUMN IF NOT EXISTS customs_status TEXT;

-- ย้อนกลับ (ข้อมูลในคอลัมน์เหล่านี้จะหาย): ต้องย้อนโค้ดหรือรอให้ server รีสตาร์ตก่อนใช้งานต่อ
-- ALTER TABLE public.jobs
--   DROP COLUMN IF EXISTS vessel,
--   DROP COLUMN IF EXISTS feeder,
--   DROP COLUMN IF EXISTS carrier,
--   DROP COLUMN IF EXISTS flight_no,
--   DROP COLUMN IF EXISTS flight_time,
--   DROP COLUMN IF EXISTS customs_status;
