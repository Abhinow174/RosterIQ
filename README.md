# RosterIQ — Smart Roster Management System

**Datastraw AI + Tech Internship Assessment**  
**Author:** Abhinav Roshan Singh

RosterIQ is a browser-based workforce planning tool that generates and validates monthly schedules across multiple client brands, processes, and operational pods. Rather than treating the roster as a calendar, it models resource allocation as a constraint optimisation problem.

> The demonstration workspace uses fictional employees and brands. Administrative credentials are shared privately with evaluators, not stored in this repository.

## Demo links

- Application: https://roster-iq-lime.vercel.app
- Backend API: https://rosteriq-wl4w.onrender.com
- LinkedIn: https://www.linkedin.com/in/abhinavsingh174/

## Features

- Monthly roster generation with Google OR-Tools CP-SAT.
- 35 employees, 25 brands, five pods, four process categories, and 100 brand-process combinations.
- Many-to-many employee eligibility, primary and backup allocations.
- Brand and process-specific calendars, public holidays, and date-specific staffing overrides.
- Mandatory weekly offs, approved leave, compensatory offs, and unavailability.
- Employee preferences, capacity limits, and primary-resource preference.
- Strict optimisation and best-effort fallback for infeasible coverage.
- Independent validation, detailed conflict diagnostics, ranked backup candidates, and server-validated repair previews.
- Company, pod, brand, process, and employee-focused schedule views.
- Manual edits with revalidation, daily coverage view, and CSV export.
- Administrative configuration and atomic versioned roster saving in Supabase.

## Technology and architecture

| Layer | Technology |
|---|---|
| Frontend | Next.js, TypeScript, CSS, Lucide |
| Backend | FastAPI, Python, HTTPX |
| Optimisation | Google OR-Tools CP-SAT |
| Database | Supabase PostgreSQL |
| Data access | Supabase REST API / PostgREST and PostgreSQL RPC |
| Database lifecycle | Supabase CLI versioned SQL migrations |
| Dependencies | uv and npm lockfiles |
| Deployment | Render (API) and Vercel (frontend) |
| Testing | Pytest, API smoke script, Next.js production build |

```text
Browser / Next.js
       |
       | REST API
       v
FastAPI
       |
       +---- Data service -> Supabase PostgreSQL
       |
       +---- CP-SAT scheduling engine
       |
       +---- Independent validator
       |
       +---- Atomic save_roster RPC -> persisted roster
```

The frontend never receives the Supabase secret key. All privileged database access is server-side.

## Data model

- **pods / employees:** employees belong to pods; pods reference a lead.
- **brands / processes / brand_processes:** brand-process records connect client requirements to reusable process types, operating calendars and staffing needs.
- **assignments:** connects qualified employees to brand-process records and distinguishes primary and backup resources.
- **leaves / holidays / preferences / coverage_overrides:** scheduling restrictions and preferences.
- **rosters / roster_entries / roster_allocations:** versioned monthly schedules, employee-day availability and actual daily assignments.

Eligibility and actual daily allocation are intentionally separated. An employee can be qualified for many processes without being scheduled on all of them.

## Scheduling approach

A Boolean working-day variable represents whether employee e works on date d. A Boolean allocation variable represents whether e is allocated to a specific brand-process on d. Variables are created only for eligible employees and processes that need coverage.

### Mandatory constraints

- Approved absences cannot be assigned work.
- Employees receive their configured weekly-off quota.
- Allocations require a working employee and an eligible assignment.
- Daily allocation workloads must fit the employee's capacity.
- Closed processes do not receive allocations.
- In strict mode, each operating process meets its required staffing.

### Preferences and objective

Primary assignments, higher proficiency, same-pod work and preferred working/off dates receive favourable objective scores.

If strict scheduling is proven infeasible or cannot return a solution within its time limit, the planner attempts a best-effort model. Staff shortages are penalised more heavily than all secondary penalties combined. Leave, eligibility, capacity and weekly-off constraints remain mandatory.

The independent validator checks the roster after solving or manual editing. Best-effort coverage gaps remain explicit, and incomplete rosters are not presented as fully valid. A timeout is not treated as proof of infeasibility.

## Local setup

Requirements: Python 3.12, uv, Node.js (a version supported by the frontend lockfile; Node 22 recommended), npm, and access to a Supabase project.

### Database

Create a Supabase project, install the project CLI and link it:

```bash
npm ci
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --remote --dry-run --skip-vault
```

Review the pending migrations, then apply them **only to your intended project**:

```bash
npx supabase db push --remote --yes --skip-vault
```

The migrations create the schema, sample data, atomic save function and calendar overrides. Do not apply sample-data migrations to an unrelated production database.

### Backend

```bash
uv sync --locked
cp .env.example .env
```

Fill the Supabase URL, publishable key, server-side secret key and a strong private administrative key in the local .env file. Set FRONTEND_URL to the frontend origin. Never commit secrets.

```bash
uv run uvicorn rosteriq.main:app --app-dir src --reload
```

Backend: http://localhost:8000  
OpenAPI documentation: http://localhost:8000/docs

### Frontend

In another terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

### Testing

From the repository root:

```bash
PYTHONPATH=src uv run pytest -q tests/test_scheduling.py tests/test_conflict_details.py
PYTHONPATH=src uv run python scripts/test_scheduler.py
uv run python scripts/smoke_api.py
cd frontend && npm run build
```

The synthetic tests require no database connection. The live-data and API tests use the configured fictional demo database; they do not persist generated rosters. The API smoke test requires the backend to be running.

### Deployment

The root render.yaml contains the API service configuration. Set the backend environment variables in Render, and set NEXT_PUBLIC_API_URL in Vercel to the Render HTTPS URL. Deploy Vercel with the frontend directory as its root. Update Render's FRONTEND_URL to the final Vercel origin.

## Demonstration workflow

1. Choose January 2027 and generate a roster.
2. Inspect the roster and daily coverage view.
3. Change a working cell to an off day and revalidate; examine conflicts.
4. In Configuration, add an approved absence for somebody working on a date.
5. Review validation and backup candidates, then regenerate.
6. Review coverage, save a version with the administrative key, or export CSV.
7. Remove any temporary demonstration absence when finished.

## Tell us how you think

### 1. How did you model employees, brands, processes, pods, and their relationships?

I used a relational PostgreSQL schema because these entities have shared and many-to-many relationships. Employees and brands belong to pods. A separate brand_processes table represents each client's actual process requirements. Assignments connect employees and brand-process combinations, including primary and backup eligibility. This allows adding new resources and processes without changing the solver code. Actual daily allocations are stored separately against employee-day roster entries.

### 2. How does the system generate a roster and determine whether it satisfies the required constraints?

The backend loads the selected month's data, builds a calendar and availability map, and creates Boolean working and allocation variables. CP-SAT enforces availability, rest, eligibility, daily capacity and required process coverage. An objective prefers primary staff, proficiency, local pod assignments and requested off/work dates. After solving, a separate Python validator checks the returned employee-day records and allocations. Its output contains coverage percentages, hard-rule violations and uncovered staffing requirements.

### 3. How did you handle single-resource brands and multi-resource brands?

A single-resource brand has one primary employee qualified for its processes, while multi-resource brands have two or three primary resources eligible for different or overlapping processes. The same relational assignment model supports both. Daily workload units allow one employee to cover multiple processes without exceeding capacity. A process can also require multiple staff on the same date. Backups are eligibility records rather than automatically assigned employees.

### 4. What if an employee handling all processes for a brand is unavailable?

An approved leave or off day excludes that employee from the relevant allocations. The solver checks other eligible employees, their working status and daily capacity; if an eligible backup is available, it can be assigned. If no valid replacement exists, best-effort scheduling records the uncovered staff slots. The conflict centre reports the affected brand, process and date, along with eligible candidates that have capacity in the current schedule. Suggested replacements still require validation before committing multiple changes.

### 5. How does the system handle conflicting requirements or insufficient staffing?

The engine first attempts strict scheduling. When this does not return a valid solution, a second model introduces explicit shortage variables. It minimises shortages without violating availability, mandatory rest, qualification or capacity. Shortages are then surfaced as coverage gaps. The solver distinguishes optimal, feasible, infeasible, unknown and invalid-model outcomes, so a time limit is not falsely reported as proof of infeasibility.

### 6. What was automated, and what stays under human control?

Automated tasks include loading configuration, generating rosters, applying scheduling constraints, identifying coverage gaps, ranking potential backups and checking manual edits. Managers control staffing rules, eligibility, approved leave, manual adjustments and persistent saves. This separation is intentional: the system cannot make decisions about contractual client requirements or employee exceptions without manager approval.

### 7. If the company doubled its workforce and brand count, what would you change?

I would continue creating only eligible allocation variables and index the key database lookups. I would benchmark solver performance on larger representative datasets, tune worker counts and time limits, introduce warm starts or hints from previous rosters, and move optimisation into a background job queue. I would add caching or transactional configuration snapshots, pagination on large roster views, and operational monitoring rather than assuming the solve time grows linearly with the workforce.

### 8. If I had one more week, what would I improve?

I would introduce Supabase Auth and role-based authorization for managers and pod leads, a proper publishing and approval workflow, shift start/end times for exact overlap detection, month-boundary rest continuity, and partial regeneration that preserves unchanged assignments. I would also extend automated tests with property-based testing, concurrent edits and larger performance benchmarks. Reliability and operational control would take priority over additional visual features.

## Assumptions and limitations

- All sample employee and brand details are fictional.
- Workload units approximate daily capacity rather than modelling real clock-based shift overlaps. A working day can contain zero allocations (standby).
- A process calendar inherits its brand calendar unless explicitly overridden. A date-specific minimum overrides that calendar; zero closes the process for the date.
- Mandatory weekly-off quotas are prorated for partial ISO weeks and capped by non-absence days. Rest across adjacent months is not yet modelled.
- Approved leave is separate from weekly off. Comp-off and unavailability are separate statuses.
- Backup eligibility is intentionally broad in the fictional seed dataset; actual workforce skill limits can be configured.
- Saved rosters are validated before persistence, and drafts can contain coverage gaps. There is no full publishing/approval workflow yet.
- Saved roster validation metadata reflects the rules used at the time of saving; configuration changes are separately revalidated against current rules.
- Administrative key protection is a demo safeguard, not identity-based production authentication. Public preview endpoints must be used only with fictional data.
- Cloud solver performance depends on infrastructure, data and time limits. Paid or dedicated infrastructure may be needed at larger scales.

