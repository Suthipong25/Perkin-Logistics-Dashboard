-- Activity log: login/logout และการแก้ไขข้อมูล (อัปโหลด, แก้ Job, สร้างไฟล์สำรอง)
-- เพิ่มอย่างเดียว ไม่แตะตารางเดิม รันซ้ำได้
CREATE TABLE IF NOT EXISTS public.activity_log (
  id      BIGSERIAL PRIMARY KEY,
  at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id TEXT NOT NULL DEFAULT '',
  action  TEXT NOT NULL,
  ok      BOOLEAN NOT NULL DEFAULT true,
  detail  JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS activity_log_at_idx ON public.activity_log (at DESC);

-- ปิดการเข้าถึงผ่าน Supabase API (anon/authenticated) — เว็บเชื่อมด้วย role postgres ซึ่งข้าม RLS
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

-- ย้อนกลับ (log ทั้งหมดจะหาย):
-- DROP TABLE IF EXISTS public.activity_log;
