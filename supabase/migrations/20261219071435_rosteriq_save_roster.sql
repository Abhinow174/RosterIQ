
UPDATE public.processes
SET name = 'Abandoned Cart Conversions',
    description = 'Recovering abandoned shopping carts'
WHERE code = 'ACC';

CREATE FUNCTION public.save_roster(
    p_month DATE,
    p_name TEXT,
    p_status TEXT,
    p_solver_status TEXT,
    p_objective DOUBLE PRECISION,
    p_solve_time DOUBLE PRECISION,
    p_validation JSONB,
    p_entries JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
    new_roster_id UUID;
BEGIN

    IF p_status NOT IN ('draft', 'generated') THEN
        RAISE EXCEPTION 'Invalid roster status';
    END IF;

    INSERT INTO public.rosters (
        name,
        roster_month,
        status,
        solver_status,
        objective_value,
        solve_time_seconds,
        diagnostics
    )
    VALUES (
        p_name,
        p_month,
        p_status,
        p_solver_status,
        p_objective,
        p_solve_time,
        p_validation
    )
    RETURNING id INTO new_roster_id;

    INSERT INTO public.roster_entries (
        roster_id,
        employee_id,
        work_date,
        status,
        is_manual_override
    )
    SELECT
        new_roster_id,
        (entry->>'employee_id')::UUID,
        (entry->>'work_date')::DATE,
        entry->>'status',
        COALESCE(
            (entry->>'is_manual_override')::BOOLEAN,
            FALSE
        )
    FROM jsonb_array_elements(p_entries) AS entry;

    INSERT INTO public.roster_allocations (
        roster_entry_id,
        brand_process_id,
        workload_units,
        is_backup
    )
    SELECT
        re.id,
        (allocation->>'brand_process_id')::UUID,
        (allocation->>'workload_units')::INTEGER,
        COALESCE(
            (allocation->>'is_backup')::BOOLEAN,
            FALSE
        )
    FROM jsonb_array_elements(p_entries) AS entry
    JOIN public.roster_entries re
        ON re.roster_id = new_roster_id
        AND re.employee_id = (entry->>'employee_id')::UUID
        AND re.work_date = (entry->>'work_date')::DATE
    CROSS JOIN LATERAL
        jsonb_array_elements(
            COALESCE(entry->'allocations', '[]'::JSONB)
        ) AS allocation;

    RETURN new_roster_id;

END;
$$;

REVOKE ALL ON FUNCTION public.save_roster(
    DATE, TEXT, TEXT, TEXT,
    DOUBLE PRECISION, DOUBLE PRECISION,
    JSONB, JSONB
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.save_roster(
    DATE, TEXT, TEXT, TEXT,
    DOUBLE PRECISION, DOUBLE PRECISION,
    JSONB, JSONB
) TO service_role;

NOTIFY pgrst, 'reload schema';

