-- ============================================================================
-- Perkin Logistics Dashboard - Canonical PostgreSQL Schema (Idempotent)
-- Synced with live Supabase PostgreSQL database & src/lib/db.ts
-- Safe to run on both fresh databases and existing databases migrated from
-- sql/postgres_migration.sql.
-- ============================================================================

-- 1. public.jobs
CREATE TABLE IF NOT EXISTS public.jobs (
    id TEXT PRIMARY KEY,
    job_no TEXT NOT NULL,
    service TEXT NOT NULL,
    service_label TEXT,
    status TEXT NOT NULL,
    status_detail TEXT,
    status_raw TEXT,
    customer TEXT,
    consignee TEXT,
    bl TEXT,
    mbl TEXT,
    hbl TEXT,
    join_no TEXT,
    update_status TEXT,
    etd DATE,
    eta DATE,
    job_date DATE,
    month TEXT,
    year INTEGER,
    draft_customs BOOLEAN DEFAULT false,
    advance_doc BOOLEAN DEFAULT false,
    do_released BOOLEAN DEFAULT false,
    customs_filed BOOLEAN DEFAULT false,
    cleared BOOLEAN DEFAULT false,
    draft_date DATE,
    customs_date DATE,
    do_date DATE,
    clear_date DATE,
    advance_date DATE,
    remark TEXT,
    source_sheet TEXT,
    source_row INTEGER,
    running_no INTEGER,
    version INTEGER DEFAULT 1,
    next_action TEXT,
    age_days INTEGER,
    flags JSONB,
    invoice_no TEXT,
    container_type TEXT,
    gross_weight NUMERIC(12,2),
    cbm NUMERIC(12,2),
    commodity TEXT,
    cs_name TEXT,
    data_source TEXT,
    declaration_no TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade path for databases initialized from legacy postgres_migration.sql
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS declaration_no TEXT;

CREATE INDEX IF NOT EXISTS idx_jobs_customer ON public.jobs (customer);
CREATE INDEX IF NOT EXISTS idx_jobs_job_no ON public.jobs (job_no);
CREATE INDEX IF NOT EXISTS idx_jobs_month ON public.jobs (month);
CREATE INDEX IF NOT EXISTS idx_jobs_service ON public.jobs (service);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON public.jobs (status);

-- 2. public.job_history
CREATE TABLE IF NOT EXISTS public.job_history (
    id SERIAL PRIMARY KEY,
    job_no TEXT NOT NULL,
    field_name TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    source_file TEXT,
    changed_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_history_job_no ON public.job_history (job_no);

-- 3. public.transport_trips
CREATE TABLE IF NOT EXISTS public.transport_trips (
    trip_no TEXT PRIMARY KEY,
    job_no TEXT,
    customer TEXT,
    driver TEXT,
    truck_type TEXT,
    deliver_date TEXT,
    status TEXT,
    pod TEXT,
    driver_name TEXT,
    transporter TEXT,
    plate_no TEXT,
    pickup_location TEXT,
    pickup_date TEXT,
    delivery_location TEXT,
    return_depot TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- Upgrade path for databases initialized from legacy postgres_migration.sql
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS driver_name TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS transporter TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS plate_no TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS pickup_location TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS pickup_date TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS delivery_location TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS return_depot TEXT;
-- Transport Performance report (2026-12-10)
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS join_no TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS delivery_by TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS delivery_request_date TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS delivery_actual_date TEXT;
ALTER TABLE public.transport_trips ADD COLUMN IF NOT EXISTS invoice_no TEXT;

-- 4. public.snapshots
CREATE TABLE IF NOT EXISTS public.snapshots (
    id SERIAL PRIMARY KEY,
    snapshot_date TEXT NOT NULL,
    total_jobs INTEGER NOT NULL,
    completed_jobs INTEGER NOT NULL,
    in_progress_jobs INTEGER NOT NULL,
    cancelled_jobs INTEGER NOT NULL,
    services_breakdown JSONB,
    monthly_breakdown JSONB,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 5. public.vehicle_costs
CREATE TABLE IF NOT EXISTS public.vehicle_costs (
    id SERIAL PRIMARY KEY,
    from_location VARCHAR(150) NOT NULL,
    to_location VARCHAR(150) NOT NULL,
    receive_location VARCHAR(255) DEFAULT '',
    to_province VARCHAR(150) DEFAULT '',
    to_city VARCHAR(150) DEFAULT '',
    to_detail_location VARCHAR(255) DEFAULT '',
    send_location VARCHAR(255) DEFAULT '',
    vehicle_type VARCHAR(100) NOT NULL,
    company VARCHAR(200) NOT NULL,
    cost NUMERIC(12,2) NOT NULL,
    original_cost NUMERIC(12,2) NOT NULL,
    is_edited BOOLEAN DEFAULT false,
    source_row INTEGER,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_costs_from ON public.vehicle_costs (from_location);
CREATE INDEX IF NOT EXISTS idx_costs_province ON public.vehicle_costs (to_province);
CREATE INDEX IF NOT EXISTS idx_costs_to ON public.vehicle_costs (to_location);
CREATE INDEX IF NOT EXISTS idx_costs_vehicle ON public.vehicle_costs (vehicle_type);

-- 6. public.advances
CREATE TABLE IF NOT EXISTS public.advances (
    adv_no TEXT PRIMARY KEY,
    job_no TEXT,
    join_no TEXT,
    obl TEXT,
    hbl TEXT,
    customer TEXT,
    pay_to TEXT,
    branch TEXT,
    adv_date DATE,
    amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    company_receipt NUMERIC(12,2) DEFAULT 0,
    customer_receipt NUMERIC(12,2) DEFAULT 0,
    no_receipt NUMERIC(12,2) DEFAULT 0,
    cleared NUMERIC(12,2) NOT NULL DEFAULT 0,
    diff NUMERIC(12,2) DEFAULT 0,
    clear_no TEXT,
    clear_date DATE,
    rec_pay_doc_no TEXT,
    status_raw TEXT,
    batch_adv_no TEXT,
    batch_adv_status TEXT,
    shipping TEXT,
    age_days INTEGER DEFAULT 0,
    state TEXT NOT NULL DEFAULT 'pending',
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_advances_job_no ON public.advances (job_no);
CREATE INDEX IF NOT EXISTS idx_advances_join_no ON public.advances (join_no);
CREATE INDEX IF NOT EXISTS idx_advances_customer ON public.advances (customer);
CREATE INDEX IF NOT EXISTS idx_advances_state ON public.advances (state);
CREATE INDEX IF NOT EXISTS idx_advances_adv_date ON public.advances (adv_date);
