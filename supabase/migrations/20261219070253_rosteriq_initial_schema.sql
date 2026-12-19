
-- ==========================================
-- ROSTERIQ DATABASE SCHEMA
-- ==========================================

-- 1. PODS

CREATE TABLE public.pods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. EMPLOYEES

CREATE TABLE public.employees (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_code TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT UNIQUE,
    pod_id UUID NOT NULL REFERENCES public.pods(id),
    role TEXT NOT NULL DEFAULT 'associate'
        CHECK (role IN ('associate', 'pod_lead', 'manager')),
    daily_capacity INTEGER NOT NULL DEFAULT 8
        CHECK (daily_capacity > 0),
    weekly_offs INTEGER NOT NULL DEFAULT 1
        CHECK (weekly_offs BETWEEN 1 AND 6),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.pods
ADD COLUMN lead_id UUID REFERENCES public.employees(id);

-- 3. BRANDS

CREATE TABLE public.brands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    pod_id UUID NOT NULL REFERENCES public.pods(id),
    operating_calendar TEXT NOT NULL
        CHECK (
            operating_calendar IN (
                'all_days',
                'holidays_off',
                'sundays_holidays_off'
            )
        ),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PROCESSES

CREATE TABLE public.processes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT
);

-- 5. BRAND PROCESS REQUIREMENTS

CREATE TABLE public.brand_processes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_id UUID NOT NULL REFERENCES public.brands(id),
    process_id UUID NOT NULL REFERENCES public.processes(id),
    minimum_staff INTEGER NOT NULL DEFAULT 1
        CHECK (minimum_staff >= 0),
    workload_units INTEGER NOT NULL DEFAULT 2
        CHECK (workload_units > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (brand_id, process_id)
);

-- 6. EMPLOYEE ASSIGNMENTS

CREATE TABLE public.assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES public.employees(id),
    brand_process_id UUID NOT NULL
        REFERENCES public.brand_processes(id),
    assignment_type TEXT NOT NULL DEFAULT 'primary'
        CHECK (
            assignment_type IN ('primary', 'backup')
        ),
    proficiency INTEGER NOT NULL DEFAULT 3
        CHECK (proficiency BETWEEN 1 AND 5),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (employee_id, brand_process_id)
);

-- 7. LEAVES AND COMPENSATORY OFFS

CREATE TABLE public.leaves (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES public.employees(id),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    leave_type TEXT NOT NULL
        CHECK (
            leave_type IN (
                'casual',
                'sick',
                'earned',
                'comp_off',
                'unavailable'
            )
        ),
    status TEXT NOT NULL DEFAULT 'approved'
        CHECK (
            status IN ('pending', 'approved', 'rejected')
        ),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (end_date >= start_date)
);

-- 8. HOLIDAYS

CREATE TABLE public.holidays (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    holiday_date DATE NOT NULL UNIQUE,
    name TEXT NOT NULL
);

-- 9. EMPLOYEE PREFERENCES

CREATE TABLE public.preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES public.employees(id),
    preferred_date DATE NOT NULL,
    preference_type TEXT NOT NULL
        CHECK (
            preference_type IN ('prefer_off', 'prefer_work')
        ),
    priority INTEGER NOT NULL DEFAULT 1
        CHECK (priority BETWEEN 1 AND 5),
    UNIQUE (employee_id, preferred_date)
);

-- 10. MONTHLY ROSTERS

CREATE TABLE public.rosters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    roster_month DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft'
        CHECK (
            status IN (
                'draft',
                'generated',
                'published',
                'infeasible'
            )
        ),
    solver_status TEXT,
    objective_value DOUBLE PRECISION,
    solve_time_seconds DOUBLE PRECISION,
    diagnostics JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (EXTRACT(DAY FROM roster_month) = 1)
);

-- 11. DAILY EMPLOYEE ROSTER

CREATE TABLE public.roster_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    roster_id UUID NOT NULL
        REFERENCES public.rosters(id) ON DELETE CASCADE,
    employee_id UUID NOT NULL REFERENCES public.employees(id),
    work_date DATE NOT NULL,
    status TEXT NOT NULL
        CHECK (
            status IN (
                'working',
                'weekly_off',
                'leave',
                'comp_off',
                'holiday',
                'unavailable'
            )
        ),
    is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    UNIQUE (roster_id, employee_id, work_date)
);

-- 12. DAILY PROCESS ALLOCATIONS

CREATE TABLE public.roster_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    roster_entry_id UUID NOT NULL
        REFERENCES public.roster_entries(id) ON DELETE CASCADE,
    brand_process_id UUID NOT NULL
        REFERENCES public.brand_processes(id),
    workload_units INTEGER NOT NULL
        CHECK (workload_units > 0),
    is_backup BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (roster_entry_id, brand_process_id)
);

-- ==========================================
-- INDEXES
-- ==========================================

CREATE INDEX idx_employees_pod
ON public.employees(pod_id);

CREATE INDEX idx_brands_pod
ON public.brands(pod_id);

CREATE INDEX idx_brand_processes_brand
ON public.brand_processes(brand_id);

CREATE INDEX idx_assignments_employee
ON public.assignments(employee_id);

CREATE INDEX idx_assignments_process
ON public.assignments(brand_process_id);

CREATE INDEX idx_leaves_employee_dates
ON public.leaves(employee_id, start_date, end_date);

CREATE INDEX idx_preferences_employee_date
ON public.preferences(employee_id, preferred_date);

CREATE INDEX idx_rosters_month
ON public.rosters(roster_month);

CREATE INDEX idx_roster_entries_date
ON public.roster_entries(roster_id, work_date);

CREATE INDEX idx_roster_allocations_process
ON public.roster_allocations(brand_process_id);

-- ==========================================
-- SECURITY
-- ==========================================

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'pods',
        'employees',
        'brands',
        'processes',
        'brand_processes',
        'assignments',
        'leaves',
        'holidays',
        'preferences',
        'rosters',
        'roster_entries',
        'roster_allocations'
    ]
    LOOP
        EXECUTE format(
            'ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',
            table_name
        );

        EXECUTE format(
            'REVOKE ALL ON public.%I FROM anon, authenticated',
            table_name
        );

        EXECUTE format(
            'GRANT SELECT, INSERT, UPDATE, DELETE
             ON public.%I TO service_role',
            table_name
        );
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

