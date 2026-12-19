# RosterIQ

**Constraint-powered workforce scheduling for multi-brand operations.**

RosterIQ is a full-stack workforce planning application I built to turn a complex monthly scheduling problem into a practical, interactive operations dashboard. It generates staff rosters, checks staffing coverage, detects rule violations, and helps a manager resolve conflicts without manually rebuilding an entire spreadsheet.

[Live application](https://roster-iq-lime.vercel.app) · [Interactive API docs](https://rosteriq-wl4w.onrender.com/docs) · [Architecture & approach](docs/approach.md)

> The live demo uses a fictional workforce. Administrative credentials are shared privately; public preview endpoints do not require the database secret key. The free backend may take a moment to wake up.

## What I built

| Employees | Client brands | Operational pods | Brand-process requirements |
| :---: | :---: | :---: | :---: |
| **35** | **25** | **5** | **100** |

### A representative local optimisation run (baseline scheduler)

| Solver status | Coverage | Hard-rule violations | Solver time |
| :---: | :---: | :---: | :---: |
| **OPTIMAL** | **100%** | **0** | **1.4 s** |

Generated **1,085 employee-day entries** and **2,640 process allocations** for January 2027 on my MacBook. This was a measured baseline run before the additional scheduling strategies were introduced. The multi-strategy regression tests and frontend production build subsequently passed locally; I have not yet benchmarked all four strategies on the hosted dataset. Solve times and coverage are not guaranteed for every configuration.

The most interesting part of this project was not displaying a roster. It was modelling how an employee's availability affects every client, process and team that depends on them, and then making the resulting decisions understandable to a human manager.

## Features

- **Automatic monthly scheduling:** optimisation considers staff availability, employee–process eligibility, capacity, weekly offs, holidays, leave, comp-offs and process-specific operating calendars.
- **Four optimisation strategies:** choose maximum coverage, fair scheduling, employee preferences or minimum disruption using the same constraint model.
- **Comparative planning:** generate an alternative without replacing the current draft, compare coverage, workload spread, weekend offs, preferences and exact allocation changes, then explicitly adopt a revalidated plan.
- **Interactive roster:** view the company-wide schedule or filter by pod, employee, brand and process; inspect and edit individual employee-day allocations.
- **Coverage analytics:** identify which brand-process requirements are covered on every operating day.
- **Actionable conflict resolution:** see the affected employee, date or process, required versus actual values, ranked backup candidates and proposed fixes. Preview repairs against the independent server validator before applying them.
- **Configurable workforce:** manage employees, brands, pods, assignments, operating rules, exceptions and preferences without changing the scheduling code.
- **Reviewed automatic regeneration:** opt in to generate a minimum-disruption proposal when a configuration change invalidates the current draft; inspect the differences before accepting it.
- **Persistent roster versions:** save validated drafts through a restricted database function, load saved schedules and export a roster to CSV.
- **Graceful handling of infeasibility:** explicitly report uncovered staffing requirements when a fully covered solution cannot be found.

## How it works

```mermaid
flowchart LR
    U["Operations workspace"] --> F["Next.js frontend"]
    F <-->|REST API| A["FastAPI"]
    A <--> D[("Supabase PostgreSQL")]
    A --> S["CP-SAT scheduler<br/>Selectable objective"]
    S --> V["Independent validator"]
    A --> V
    V --> A
    A --> R["Atomic roster save"]
    R --> D
```

The frontend sends configuration and scheduling requests to FastAPI. The backend loads the relevant monthly data, constructs the optimisation problem and returns a generated roster with independent validation results.

### 1. Model the real constraints

I chose **Google OR-Tools CP-SAT** because roster generation is a discrete optimisation problem. Boolean variables represent whether an employee works on a given date and whether they cover a particular brand-process requirement. The model only creates allocation variables for eligible employee/process combinations.

| Hard constraints | Optimisation preferences |
| :--- | :--- |
| Approved absence and employee availability | Primary rather than backup allocations |
| Mandatory weekly-off quota | Higher proficiency |
| Qualification for the assigned process | Same-pod assignments |
| Daily workload capacity | Preferred working and off dates |
| Process operating calendar | Balanced utilisation and weekend offs |
| Minimum staffing in strict mode | Minimum changes from an existing plan |

### 2. Choose the objective

I separated hard scheduling rules from the optimisation objective so a manager can explore different plans without weakening mandatory constraints.

| Strategy | What it optimises |
| :--- | :--- |
| **Maximum coverage** | Coverage first; then lower assignment penalties, more primary staff, proficiency, pod alignment and preferences. |
| **Fair scheduling** | Reduce the spread between employees' monthly workload utilisation and their weekend-off counts. Utilisation is assigned workload divided by each employee's working-day capacity. |
| **Employee preferences** | Prioritise satisfying requested working and non-working days, weighted by employee preference priority, before assignment penalties. |
| **Minimum disruption** | Minimise changes in working/off status and allocation membership relative to an existing roster, then optimise the secondary assignment and preference costs. |

Coverage has priority over soft objectives in the best-effort model. In the fair-scheduling objective, a one-day weekend-off spread difference is weighted as ten utilisation percentage points; that is a modelling choice, not a claim of perfect fairness. Minimum disruption also uses the baseline as a solver hint. An already valid baseline may be returned unchanged.

### 3. Handle impossible scenarios explicitly

The scheduler first attempts to satisfy strict staffing requirements. If no solution is found, a best-effort model uses shortage variables to minimise uncovered staff slots while preserving mandatory availability, rest, eligibility and capacity constraints. An optimisation timeout is not reported as proof of infeasibility. A feasible incumbent is independently validated, but only an OPTIMAL status proves optimality for the encoded objective.

### 4. Validate and repair

A separate validator checks the employee-day records and allocations, including manual edits, rather than treating the solver's result as automatically correct.

For example, marking a working employee as unavailable can create shortages in several processes on the same date. RosterIQ identifies those shortages, recommends eligible working employees with sufficient remaining capacity, and previews repairs against the entire roster. A proposed repair is rejected if it creates a new mandatory violation or worsens coverage; an accepted repair updates the draft, not the saved roster, until a manager explicitly saves it.

### 5. Compare alternatives before adopting them

Once a current draft exists, selecting another strategy generates a separate candidate. The comparison view presents both plans with coverage, uncovered staff slots, mandatory violations, capacity-adjusted workload spread, weekend-off spread, weighted preference satisfaction and backup utilisation. It also shows which employee-days, statuses and process allocations changed.

Managers can choose an alternative after a fresh server validation. Saved versions are available for comparison, but their validation metadata is historical; older records may not contain the newer quality metrics. Alternatives remain in the current browser session until explicitly adopted or saved, and the same objectives may legitimately produce identical schedules.

For configuration changes, opt-in automatic regeneration revalidates the current draft first. If the draft becomes invalid, the scheduler proposes a minimum-disruption revision. The manager reviews and accepts an improved proposal manually rather than having the application silently overwrite a published schedule.

## Tech stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js, TypeScript, CSS, Lucide |
| **Backend** | Python 3.12, FastAPI, HTTPX |
| **Optimisation** | Google OR-Tools CP-SAT |
| **Database** | Supabase PostgreSQL, PostgREST, PostgreSQL RPC |
| **Infrastructure** | Vercel, Render, Supabase CLI |
| **Tooling & tests** | uv, npm, Pytest, API smoke tests, Next.js production build |

Privileged database access is server-side. The Supabase secret key is never sent to the frontend.

## Database design

The relational model separates who is qualified to do a task from who is actually scheduled to do it on a specific date.

```text
pods ── employees
  │        │
  │     assignments ─── brand_processes ─── processes
  │                          │
  └──── brands ──────────────┘

leaves · holidays · preferences · coverage_overrides
                         │
                  scheduling engine
                         │
         rosters → roster_entries → roster_allocations
```

- **Employees and pods:** employees belong to operational pods; each pod references a lead.
- **Brands and processes:** reusable process types are connected to each client's operating calendar and minimum staffing through brand-process records.
- **Assignments:** many-to-many eligibility, including primary and backup roles and proficiency.
- **Scheduling inputs:** holidays, leave, preferences and date-specific coverage overrides.
- **Roster history:** versioned rosters contain employee-day entries and their actual process allocations.

This makes new employees, skills, clients and staffing rules data changes rather than hard-coded solver changes.

The fictional sample contains **20 single-primary brands (80%)** and five multi-primary brands (three with two primary employees and two with three). Five pods contain seven employees each. Some processes have overlapping primary eligibility and minimum staffing above one. Backup eligibility is recorded separately from primary responsibility.

## Try the demo

1. Open the [live application](https://roster-iq-lime.vercel.app), select **January 2027**, and generate a roster with **Maximum coverage**.
2. Switch to **Fair scheduling** and select **Generate alternative**. Compare the two plans' coverage, quality metrics and changed employee-days.
3. Adopt a preferred, revalidated plan or keep the current draft.
4. Open a working employee's cell and change their status to weekly off.
5. Apply and validate the change, then open **Conflicts**. Review an eligible repair, click **Preview fix**, and apply it if validated.
6. Try **Minimum disruption** to regenerate from the current draft, or export to CSV. Saving a version requires the private administrative key.

A draft can contain conflicts; it is not presented as a fully valid roster. Unsaved changes do not update the database.

## Run locally

**Prerequisites:** Python 3.12, [uv](https://docs.astral.sh/uv/), Node.js (22 recommended), npm, and a Supabase project.

Clone the repository:

```bash
git clone https://github.com/Abhinow174/RosterIQ.git
cd RosterIQ
```

### Database

Install the Supabase CLI dependency and link your own project.

```bash
npm ci
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --remote --dry-run --skip-vault
```

After reviewing the pending migrations and confirming the destination, apply them:

```bash
npx supabase db push --remote --yes --skip-vault
```

The migrations include the schema, fictional sample data, atomic save function and calendar overrides. Do not push sample-data migrations to an unrelated or production database.

### Backend

From the repository root:

```bash
uv sync --locked
cp .env.example .env
```

Populate the environment file with your own Supabase project URL, publishable key, server-side secret key and private administrative key. Set `FRONTEND_URL` to the frontend origin. Never commit credentials.

```bash
uv run uvicorn rosteriq.main:app --app-dir src --reload
```

API: [localhost:8000](http://localhost:8000) · Swagger: [localhost:8000/docs](http://localhost:8000/docs)

### Frontend

In a second terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000).

### Tests

Run from the repository root:

```bash
PYTHONPATH=src uv run pytest -q tests
PYTHONPATH=src uv run python scripts/test_scheduler.py
uv run python scripts/smoke_api.py
(cd frontend && npm run build)
```

Synthetic tests do not require a database connection. The regression suite covers hard constraints, best-effort coverage, conflict details, strategy-specific objectives, fairness, preference priority and baseline preservation. The live-data and API tests use the configured fictional demo database and do not persist generated rosters. The API smoke test requires a running backend.

### Deployment

The repository includes `render.yaml` for the backend. Deploy the frontend on Vercel with `frontend` as its root and `NEXT_PUBLIC_API_URL` set to the Render API origin. Configure the backend's `FRONTEND_URL` with the Vercel origin and store server secrets only in Render or another backend environment.

## Engineering decisions and trade-offs

<details>
<summary><strong>1. How did I model employees, brands, processes, pods and their relationships?</strong></summary>

I used PostgreSQL because the domain contains both hierarchical and many-to-many relationships. Employees and brands belong to pods. A separate brand-process table models a client's process-specific requirements. Assignments connect qualified employees to these requirements, distinguishing primary resources from backups. Actual daily allocations live separately against employee-day roster entries, so eligibility and scheduling are not conflated.

</details>

<details>
<summary><strong>2. How does the system generate and validate a roster?</strong></summary>

The backend loads monthly data, builds a calendar and availability map, then creates Boolean working and allocation variables. CP-SAT enforces availability, rest, eligibility, capacity and required process coverage in strict mode. Selectable objectives optimise primary assignment quality, fairness, employee preferences or minimum disruption while preserving the hard constraints. An independent Python validator checks the returned roster and reports coverage, hard-rule violations, uncovered staffing requirements and quality metrics. New strategy results are separate candidates until the manager chooses one.

</details>

<details>
<summary><strong>3. How did I handle single-resource and multi-resource brands?</strong></summary>

A single-resource brand has one primary employee qualified for its processes, while a multi-resource brand has two or three primary resources eligible for separate or overlapping processes. Both fit the same relational assignment model. Workload units allow employees to cover multiple processes within daily capacity, while individual process requirements can require multiple employees on a date. Backup eligibility does not automatically mean someone has been assigned.

</details>

<details>
<summary><strong>4. What happens if a dedicated employee is unavailable?</strong></summary>

Approved leave or an off day excludes them from allocations. The solver considers other eligible employees, working status and remaining capacity. If no valid replacement is available, the unresolved staff slots become explicit coverage gaps. The conflict centre shows the brand, process and date alongside ranked candidates; the manager can preview a replacement against the full roster before applying it.

</details>

<details>
<summary><strong>5. How does the system handle conflicting requirements or insufficient staffing?</strong></summary>

Strict optimisation is attempted first. A fallback introduces shortage variables and minimises them without relaxing mandatory rest, qualification, availability or capacity. The validator surfaces uncovered slots as conflicts. Solver statuses distinguish optimal, feasible, infeasible, unknown and invalid-model results; a time limit is not confused with proof of infeasibility.

</details>

<details>
<summary><strong>6. What is automated, and what remains under human control?</strong></summary>

Loading configuration, roster generation, constraint checks, conflict identification, backup ranking and repair validation are automated. With opt-in regeneration, a configuration change that invalidates a current draft can trigger a minimum-disruption proposal. Managers remain responsible for client staffing requirements, approved leave, eligibility, choosing a strategy, accepting suggested changes and saving roster versions. Automation supports these decisions rather than silently changing contractual or employee rules.

</details>

<details>
<summary><strong>7. What would I change if the workforce and brand count doubled?</strong></summary>

I would benchmark with larger representative datasets, tune CP-SAT time limits and worker counts, continue creating only eligible allocation variables, index database lookups and test solver hints from previous rosters. I would also introduce background optimisation jobs, caching or versioned configuration snapshots, paginated roster views and operational monitoring. Solve time need not grow linearly with workforce size.

</details>

<details>
<summary><strong>8. What would I improve with an additional week?</strong></summary>

I would implement identity-based authentication and role-based access for managers and pod leads, a publishing and approval workflow, change notifications, exact shift start/end times and rest continuity across months. I would benchmark the four objectives on larger workloads, improve targeted repair beyond the current minimum-disruption strategy, and expand property-based, concurrency and performance testing before adding more visual features.

</details>

<details>
<summary><strong>Assumptions and known limitations</strong></summary>

- The sample workforce and clients are fictional.
- Daily workload units approximate capacity; real clock-based shift overlaps are not modelled. Working days may include standby employees with zero allocations.
- Process calendars inherit the brand calendar unless overridden. Date-specific staffing minima override that calendar, including closure when the minimum is zero.
- Weekly-off quotas are prorated for partial ISO weeks and capped by available days; cross-month rest continuity is not yet modelled.
- Approved leave, comp-off and unavailability are handled separately from weekly offs.
- The sample dataset deliberately includes broad backup eligibility; actual skill limits are configurable.
- Saves are validated before persistence; drafts may contain coverage gaps. A full publication and approval workflow is not yet implemented.
- Saved validation metadata is a snapshot of the rules used when saving. Comparisons across configurations may not be like-for-like; earlier saved versions may not have quality metrics.
- Strategy candidates and opt-in regeneration are session-scoped. Automatic regeneration runs after configuration changes made through the workspace when an existing draft becomes invalid; it is not a database-triggered background scheduling service. Managers explicitly adopt and save proposals.
- Fairness and preferences are soft objectives, so mandatory constraints or limited eligibility may prevent equal workload, equal weekend offs or all preferences being met. Strategies are not guaranteed to produce distinct rosters.
- An administrative key protects demo management operations. It is not a substitute for production role-based authentication.
- Cloud solve time depends on compute capacity, dataset complexity and configured time limits.

</details>

---

Built by **Abhinav Roshan Singh** · [GitHub](https://github.com/Abhinow174) · [LinkedIn](https://www.linkedin.com/in/abhinavsingh174/)

Initially developed for a technical internship assessment, RosterIQ became a practical project in constraint programming, relational data modelling, API development, validation and full-stack cloud deployment.
