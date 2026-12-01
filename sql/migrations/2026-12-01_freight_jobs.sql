-- ตารางงาน AIR/OCEAN FREIGHT (SI/SE/AI/AE) — เพิ่มอย่างเดียว ไม่แตะตารางเดิม รันซ้ำได้
-- ข้อมูลเต็มของแต่ละงานเก็บใน data (jsonb) ตามโครง FreightRecord ใน src/lib/freight-parser.ts
-- คอลัมน์อื่นแยกไว้เพื่อค้นหา/กรองใน SQL ได้สะดวก

CREATE TABLE IF NOT EXISTS public.freight_jobs (
  job_no      TEXT PRIMARY KEY,
  mode        TEXT NOT NULL CHECK (mode IN ('SI', 'SE', 'AI', 'AE')),
  job_date    DATE,
  customer    TEXT,
  status      TEXT,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS freight_jobs_mode_idx ON public.freight_jobs (mode);
CREATE INDEX IF NOT EXISTS freight_jobs_job_date_idx ON public.freight_jobs (job_date);

-- ประวัติการนำเข้า (ไฟล์ที่ใช้ + เวลา) ใช้แสดง "ข้อมูลอัปเดต" ในแท็บ
CREATE TABLE IF NOT EXISTS public.freight_imports (
  id          BIGSERIAL PRIMARY KEY,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sources     TEXT[] NOT NULL DEFAULT '{}',
  job_count   INTEGER NOT NULL
);

-- ปิดการเข้าถึงผ่าน Supabase API (anon/authenticated) — เว็บเชื่อมด้วย role postgres ซึ่งข้าม RLS
ALTER TABLE public.freight_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.freight_imports ENABLE ROW LEVEL SECURITY;

-- ย้อนกลับ (ข้อมูล Freight ในฐานข้อมูลจะหาย เว็บจะกลับไปใช้ data/freight.json):
-- DROP TABLE IF EXISTS public.freight_imports;
-- DROP TABLE IF EXISTS public.freight_jobs;
