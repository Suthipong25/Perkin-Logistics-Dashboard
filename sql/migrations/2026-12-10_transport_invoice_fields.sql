-- Transport Performance report: Join No., Delivery By, Delivery Request/Actually Date, Inv No.
-- สถานะ Booking / Control / Complete คำนวณที่หน้าเว็บจากวันส่ง + เลข INV/IV (ไม่ต้องเก็บซ้ำ)
-- เพิ่มอย่างเดียว ไม่แตะข้อมูลเดิม รันซ้ำได้ (เว็บรันคำสั่งนี้เองก่อนอ่าน/เขียนตารางเที่ยวรถครั้งแรก)
ALTER TABLE public.transport_trips
  ADD COLUMN IF NOT EXISTS join_no TEXT,
  ADD COLUMN IF NOT EXISTS delivery_by TEXT,
  ADD COLUMN IF NOT EXISTS delivery_request_date TEXT,
  ADD COLUMN IF NOT EXISTS delivery_actual_date TEXT,
  ADD COLUMN IF NOT EXISTS invoice_no TEXT;

-- ย้อนกลับ:
-- ALTER TABLE public.transport_trips
--   DROP COLUMN IF EXISTS join_no, DROP COLUMN IF EXISTS delivery_by,
--   DROP COLUMN IF EXISTS delivery_request_date, DROP COLUMN IF EXISTS delivery_actual_date,
--   DROP COLUMN IF EXISTS invoice_no;
