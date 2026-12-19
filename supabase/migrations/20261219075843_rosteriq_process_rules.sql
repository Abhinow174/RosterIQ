ALTER TABLE public.brand_processes
ADD COLUMN operating_calendar TEXT CHECK (
    operating_calendar IN ('all_days', 'holidays_off', 'sundays_holidays_off')
);

CREATE TABLE public.coverage_overrides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_process_id UUID NOT NULL REFERENCES public.brand_processes(id),
    work_date DATE NOT NULL,
    minimum_staff INTEGER NOT NULL CHECK (minimum_staff >= 0),
    UNIQUE (brand_process_id, work_date)
);

CREATE INDEX idx_coverage_overrides_date ON public.coverage_overrides(work_date);
ALTER TABLE public.coverage_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.coverage_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.coverage_overrides TO service_role;

-- Fictional demonstration: a multi-primary process requires two staff.
UPDATE public.brand_processes
SET minimum_staff = 2
WHERE id IN (
    SELECT bp.id
    FROM public.brand_processes bp
    JOIN public.assignments a ON a.brand_process_id = bp.id
    WHERE a.assignment_type = 'primary' AND a.is_active
    GROUP BY bp.id
    HAVING COUNT(*) >= 2
    ORDER BY bp.id
    LIMIT 2
);

-- A brand's customer support can operate while other processes are closed.
UPDATE public.brand_processes bp
SET operating_calendar = 'all_days'
FROM public.brands b, public.processes p
WHERE b.id = bp.brand_id AND p.id = bp.process_id
AND b.name = 'Trendora' AND p.code = 'CS';

-- A specific demonstration date has an increased staffing requirement.
INSERT INTO public.coverage_overrides (brand_process_id, work_date, minimum_staff)
SELECT bp.id, '2027-01-15', 2
FROM public.brand_processes bp
JOIN public.brands b ON b.id = bp.brand_id
JOIN public.processes p ON p.id = bp.process_id
WHERE b.name = 'Trendora' AND p.code = 'CS'
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
