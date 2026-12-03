-- SOA (AR & AP Overseas): เก็บไฟล์ที่นำเข้าแต่ละครั้งทั้งชุด ครั้งล่าสุดคือข้อมูลปัจจุบัน
-- เพิ่มอย่างเดียว ไม่แตะตารางเดิม รันซ้ำได้
CREATE TABLE IF NOT EXISTS public.soa_snapshots (
  id          BIGSERIAL PRIMARY KEY,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  file_name   TEXT NOT NULL DEFAULT '',
  data        JSONB NOT NULL
);

-- ปิดการเข้าถึงผ่าน Supabase API (anon/authenticated) — เว็บเชื่อมด้วย role postgres ซึ่งข้าม RLS
ALTER TABLE public.soa_snapshots ENABLE ROW LEVEL SECURITY;

-- ย้อนกลับ (ข้อมูล SOA ในฐานข้อมูลจะหาย):
-- DROP TABLE IF EXISTS public.soa_snapshots;
