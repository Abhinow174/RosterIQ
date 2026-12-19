
-- ==========================================
-- ROSTERIQ SAMPLE DATA
-- ==========================================

-- 1. PODS

INSERT INTO public.pods (name, description)
VALUES
('Pod Alpha', 'Fashion and lifestyle brands'),
('Pod Beta', 'Beauty and wellness brands'),
('Pod Gamma', 'Electronics and technology brands'),
('Pod Delta', 'Food and consumer goods brands'),
('Pod Omega', 'Home and miscellaneous brands');


-- 2. PROCESS CATEGORIES

INSERT INTO public.processes (code, name, description)
VALUES
('CS', 'Customer Support', 'Customer queries and complaints'),
('ACC', 'Accounts Management', 'Account and payment operations'),
('NDR', 'Non-Delivery Report', 'Delivery exception management'),
('RET', 'Retention', 'Customer retention and engagement');


-- 3. EMPLOYEES

WITH employee_data AS (
    SELECT
        n,
        (ARRAY[
            'Aarav Sharma',
            'Priya Patel',
            'Rohan Mehta',
            'Sneha Gupta',
            'Aditya Verma',
            'Neha Joshi',
            'Rahul Singh',
            'Ananya Shah',
            'Karan Malhotra',
            'Ishita Rao',
            'Vikram Desai',
            'Pooja Nair',
            'Arjun Kapoor',
            'Simran Kaur',
            'Yash Jain',
            'Meera Iyer',
            'Dhruv Shah',
            'Riya Mishra',
            'Kabir Sethi',
            'Aditi Kulkarni',
            'Manav Bhat',
            'Sakshi Sharma',
            'Dev Patel',
            'Nisha Yadav',
            'Omkar Patil',
            'Tanvi Rao',
            'Siddharth Jain',
            'Kavya Menon',
            'Varun Gupta',
            'Diya Mehta',
            'Harsh Agarwal',
            'Avni Singh',
            'Atharva Deshmukh',
            'Sanya Kapoor',
            'Reyansh Shah'
        ])[n] AS full_name
    FROM generate_series(1, 35) AS n
)

INSERT INTO public.employees (
    employee_code,
    full_name,
    email,
    pod_id,
    role,
    daily_capacity,
    weekly_offs
)
SELECT
    'EMP' || LPAD(e.n::TEXT, 3, '0'),
    e.full_name,
    'employee' || e.n || '@rosteriq.example',
    p.id,
    CASE
        WHEN e.n IN (1, 8, 15, 22, 29)
        THEN 'pod_lead'
        ELSE 'associate'
    END,
    8,
    1
FROM employee_data e
JOIN public.pods p
ON p.name = (
    ARRAY[
        'Pod Alpha',
        'Pod Beta',
        'Pod Gamma',
        'Pod Delta',
        'Pod Omega'
    ]
)[((e.n - 1) / 7) + 1];


-- 4. ASSIGN POD LEADS

UPDATE public.pods p
SET lead_id = e.id
FROM public.employees e
WHERE e.pod_id = p.id
AND e.role = 'pod_lead';


-- 5. BRANDS

WITH brand_data AS (
    SELECT
        n,
        (ARRAY[
            'UrbanThread',
            'StyleNest',
            'ModaLane',
            'Trendora',
            'WearCraft',
            'GlowBloom',
            'PureAura',
            'SkinVerse',
            'WellNest',
            'HerbalRoot',
            'TechNova',
            'GadgetGrid',
            'PixelWorks',
            'VoltEdge',
            'SmartSphere',
            'FreshBite',
            'NutriBox',
            'DailyHarvest',
            'FoodCraft',
            'GreenBasket',
            'HomeHaven',
            'DecorNest',
            'LivingSpace',
            'ComfortCraft',
            'EverydayCo'
        ])[n] AS brand_name
    FROM generate_series(1, 25) AS n
)

INSERT INTO public.brands (
    name,
    pod_id,
    operating_calendar
)
SELECT
    b.brand_name,
    p.id,
    CASE
        WHEN b.n % 5 = 0 THEN 'all_days'
        WHEN b.n % 5 = 1 THEN 'holidays_off'
        ELSE 'sundays_holidays_off'
    END
FROM brand_data b
JOIN public.pods p
ON p.name = (
    ARRAY[
        'Pod Alpha',
        'Pod Beta',
        'Pod Gamma',
        'Pod Delta',
        'Pod Omega'
    ]
)[((b.n - 1) / 5) + 1];


-- 6. BRAND PROCESS REQUIREMENTS

INSERT INTO public.brand_processes (
    brand_id,
    process_id,
    minimum_staff,
    workload_units
)
SELECT
    b.id,
    p.id,
    1,
    2
FROM public.brands b
CROSS JOIN public.processes p;


-- 7. PRIMARY EMPLOYEE ASSIGNMENTS

WITH ranked_brands AS (
    SELECT
        b.id,
        b.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY b.pod_id
            ORDER BY b.name
        ) AS brand_rank
    FROM public.brands b
),
ranked_employees AS (
    SELECT
        e.id,
        e.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY e.pod_id
            ORDER BY e.employee_code
        ) AS employee_rank
    FROM public.employees e
)

INSERT INTO public.assignments (
    employee_id,
    brand_process_id,
    assignment_type,
    proficiency
)
SELECT
    e.id,
    bp.id,
    'primary',
    5
FROM ranked_brands b
JOIN ranked_employees e
    ON e.pod_id = b.pod_id
    AND e.employee_rank = b.brand_rank
JOIN public.brand_processes bp
    ON bp.brand_id = b.id;


-- 8. MULTI-RESOURCE BRAND ASSIGNMENTS

WITH ranked_brands AS (
    SELECT
        b.id,
        b.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY b.pod_id
            ORDER BY b.name
        ) AS brand_rank
    FROM public.brands b
),
ranked_employees AS (
    SELECT
        e.id,
        e.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY e.pod_id
            ORDER BY e.employee_code
        ) AS employee_rank
    FROM public.employees e
)

INSERT INTO public.assignments (
    employee_id,
    brand_process_id,
    assignment_type,
    proficiency
)
SELECT
    e.id,
    bp.id,
    'primary',
    4
FROM ranked_brands b
JOIN ranked_employees e
    ON e.pod_id = b.pod_id
    AND e.employee_rank = 6
JOIN public.brand_processes bp
    ON bp.brand_id = b.id
JOIN public.processes p
    ON p.id = bp.process_id
WHERE b.brand_rank = 5
AND p.code IN ('CS', 'NDR')
ON CONFLICT DO NOTHING;


-- 9. ADD A THIRD PRIMARY RESOURCE TO TWO BRANDS

WITH ranked_brands AS (
    SELECT
        b.id,
        b.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY b.pod_id
            ORDER BY b.name
        ) AS brand_rank
    FROM public.brands b
),
ranked_employees AS (
    SELECT
        e.id,
        e.pod_id,
        ROW_NUMBER() OVER (
            PARTITION BY e.pod_id
            ORDER BY e.employee_code
        ) AS employee_rank
    FROM public.employees e
)

INSERT INTO public.assignments (
    employee_id,
    brand_process_id,
    assignment_type,
    proficiency
)
SELECT
    e.id,
    bp.id,
    'primary',
    4
FROM ranked_brands b
JOIN ranked_employees e
    ON e.pod_id = b.pod_id
    AND e.employee_rank = 7
JOIN public.pods pod
    ON pod.id = b.pod_id
JOIN public.brand_processes bp
    ON bp.brand_id = b.id
JOIN public.processes p
    ON p.id = bp.process_id
WHERE b.brand_rank = 5
AND pod.name IN ('Pod Alpha', 'Pod Beta')
AND p.code IN ('ACC', 'RET')
ON CONFLICT DO NOTHING;


-- 10. SAME-POD BACKUP ASSIGNMENTS

INSERT INTO public.assignments (
    employee_id,
    brand_process_id,
    assignment_type,
    proficiency
)
SELECT
    e.id,
    bp.id,
    'backup',
    3
FROM public.employees e
JOIN public.brands b
    ON b.pod_id = e.pod_id
JOIN public.brand_processes bp
    ON bp.brand_id = b.id
ON CONFLICT (employee_id, brand_process_id)
DO NOTHING;


-- 11. FLOATING EMPLOYEES

INSERT INTO public.assignments (
    employee_id,
    brand_process_id,
    assignment_type,
    proficiency
)
SELECT
    e.id,
    bp.id,
    'backup',
    4
FROM public.employees e
CROSS JOIN public.brand_processes bp
WHERE e.employee_code IN (
    'EMP021',
    'EMP028',
    'EMP035'
)
ON CONFLICT (employee_id, brand_process_id)
DO NOTHING;


-- 12. SAMPLE HOLIDAYS

INSERT INTO public.holidays (holiday_date, name)
VALUES
('2026-12-25', 'Christmas'),
('2027-01-01', 'New Year'),
('2027-01-26', 'Republic Day'),
('2027-05-01', 'Maharashtra Day'),
('2027-08-15', 'Independence Day'),
('2027-10-02', 'Gandhi Jayanti');


-- 13. APPROVED LEAVES

INSERT INTO public.leaves (
    employee_id,
    start_date,
    end_date,
    leave_type,
    status,
    reason
)
SELECT
    e.id,
    v.start_date::DATE,
    v.end_date::DATE,
    v.leave_type,
    'approved',
    v.reason
FROM (
    VALUES
    ('EMP002', '2027-01-04', '2027-01-05',
     'casual', 'Personal commitment'),

    ('EMP009', '2027-01-12', '2027-01-12',
     'comp_off', 'Compensatory off'),

    ('EMP016', '2027-01-18', '2027-01-20',
     'earned', 'Planned vacation'),

    ('EMP023', '2027-01-08', '2027-01-09',
     'unavailable', 'Prior commitment'),

    ('EMP030', '2027-01-22', '2027-01-22',
     'casual', 'Personal leave')
) AS v(
    employee_code,
    start_date,
    end_date,
    leave_type,
    reason
)
JOIN public.employees e
ON e.employee_code = v.employee_code;


-- 14. EMPLOYEE PREFERENCES

INSERT INTO public.preferences (
    employee_id,
    preferred_date,
    preference_type,
    priority
)
SELECT
    e.id,
    v.preferred_date::DATE,
    v.preference_type,
    v.priority
FROM (
    VALUES
    ('EMP001', '2027-01-10', 'prefer_off', 5),
    ('EMP004', '2027-01-17', 'prefer_off', 3),
    ('EMP008', '2027-01-03', 'prefer_off', 4),
    ('EMP012', '2027-01-24', 'prefer_work', 2),
    ('EMP017', '2027-01-10', 'prefer_off', 5),
    ('EMP020', '2027-01-31', 'prefer_off', 3),
    ('EMP025', '2027-01-16', 'prefer_off', 4),
    ('EMP032', '2027-01-23', 'prefer_off', 5)
) AS v(
    employee_code,
    preferred_date,
    preference_type,
    priority
)
JOIN public.employees e
ON e.employee_code = v.employee_code;

NOTIFY pgrst, 'reload schema';

