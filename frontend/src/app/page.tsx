"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Management from "./management";
import {
  LayoutDashboard, CalendarDays, UsersRound,
  Building2, Layers3, ShieldAlert, CalendarCheck,
  Download, Sparkles, Save, X, CheckCircle2,
  AlertTriangle, Search, RefreshCw, ChevronDown,
  Clock3, Menu, LockKeyhole, ArrowUpRight
} from "lucide-react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type Employee = {
  id: string; employee_code: string; full_name: string;
  pod_id: string; role: string; daily_capacity: number;
  weekly_offs: number;
};

type Brand = {
  id: string; name: string; pod_id: string;
  operating_calendar: string;
};

type Process = { id: string; code: string; name: string };
type Pod = { id: string; name: string; lead_id: string; description: string };
type Requirement = {
  id: string; brand_id: string; process_id: string;
  minimum_staff: number; workload_units: number; operating_calendar?: string | null;
};
type Assignment = {
  employee_id: string; brand_process_id: string;
  assignment_type: string; proficiency: number;
};
type Allocation = {
  brand_process_id: string;
  workload_units: number;
  is_backup: boolean;
};
type Entry = {
  employee_id: string; work_date: string; status: string;
  allocations: Allocation[]; is_manual_override?: boolean;
};
type Conflict = {
  type?: string;
  date?: string; brand?: string; process?: string; brand_process_id?: string;
  employee_id?: string; employee_name?: string;
  week_start?: string; week_end?: string;
  required?: number; expected?: number; actual?: number;
  expected_status?: string; actual_status?: string;
  message: string; shortage?: number; workload_units?: number;
  backup_candidates?: { employee_id: string; name: string; assignment_type: string; proficiency: number; remaining_capacity: number }[];
  blocked_candidates?: Record<string, number>;
  repair_options?: { date: string; new_status: string; removed_allocations: number; reason: string }[];
};
type Strategy = "maximum_coverage" | "fair_scheduling" | "employee_preferences" | "minimum_disruption";
const STRATEGIES: Record<Strategy, {label: string; description: string}> = {
  maximum_coverage: {label: "Maximum coverage", description: "Prioritise coverage, then primary assignments, proficiency and preferences."},
  fair_scheduling: {label: "Fair scheduling", description: "Reduce capacity-adjusted workload differences and unequal weekend offs."},
  employee_preferences: {label: "Employee preferences", description: "Prioritise requested working and off days by their priority."},
  minimum_disruption: {label: "Minimum disruption", description: "Keep the existing draft as similar as possible while satisfying current rules."},
};
type Quality = {
  utilization_spread: number | null;
  weekend_off_spread: number | null;
  preference_satisfaction: number | null;
  total_allocations: number;
  backup_allocations: number;
  backup_percentage: number | null;
};
type Validation = {
  quality?: Quality | null;
  is_valid: boolean;
  coverage_percentage: number;
  required_staff_slots: number;
  covered_staff_slots: number;
  uncovered_staff_slots: number;
  coverage_gaps: Conflict[];
  hard_violations: Conflict[];
};
type RepairPreview = {
  base: Entry[];
  baseData: Data | null;
  month: string;
  entries: Entry[];
  validation: Validation;
  title: string;
};
type Data = {
  employees: Employee[]; brands: Brand[]; pods: Pod[];
  processes: Process[]; brand_processes: Requirement[];
  assignments: Assignment[];
  leaves: {
    id: string; employee_id: string; start_date: string;
    end_date: string; leave_type: string; status: string;
  }[];
  holidays: { id: string; holiday_date: string; name: string }[];
  coverage_overrides?: { id: string; brand_process_id: string; work_date: string; minimum_staff: number }[];
};
type RegenerationProposal = {
  base: Entry[];
  baseData: Data;
  month: string;
  baseline: Validation;
  entries: Entry[];
  validation: Validation;
  solverStatus: string;
  mode: string;
};
type ComparisonPlan = {
  id: string;
  label: string;
  context: string;
  validation: Validation;
  entries?: Entry[];
};
type StrategyPlan = ComparisonPlan & {
  entries: Entry[];
  strategy: Strategy | null;
  data: Data;
  month: string;
  meta: string;
};
type SavedRoster = {
  id: string; name: string; roster_month: string; status: string;
  created_at: string; diagnostics: Validation;
};
type SolverResult = {
  entries: Entry[]; validation: Validation | null;
  solver_status: string; mode: string; solve_time_seconds: number;
  strategy?: Strategy;
};

const STATUS: Record<string, { label: string; short: string }> = {
  working: { label: "Working", short: "W" },
  weekly_off: { label: "Weekly off", short: "O" },
  leave: { label: "Leave", short: "L" },
  comp_off: { label: "Comp off", short: "C" },
  holiday: { label: "Holiday", short: "H" },
  unavailable: { label: "Unavailable", short: "U" },
};

const NAV = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Monthly roster", icon: CalendarDays },
  { name: "Employees", icon: UsersRound },
  { name: "Brands", icon: Building2 },
  { name: "Pods", icon: Layers3 },
  { name: "Leave & holidays", icon: CalendarCheck },
  { name: "Conflicts", icon: ShieldAlert },
  { name: "Coverage", icon: CalendarCheck },
  { name: "Compare rosters", icon: Layers3 },
  { name: "Configuration", icon: Layers3 },
];

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
  });

  const body = await response.json();

  if (!response.ok) {
    throw new Error(
      typeof body.detail === "string"
        ? body.detail
        : `Request failed (${response.status})`
    );
  }

  return body as T;
}

function initials(name: string) {
  return name.split(" ").slice(0, 2).map(n => n[0]).join("");
}

function readable(value: string) {
  return value.replaceAll("_", " ");
}

export default function Home() {
  const [page, setPage] = useState("Overview");
  const [month, setMonth] = useState("2027-01");
  const [data, setData] = useState<Data | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [repairPreview, setRepairPreview] = useState<RepairPreview | null>(null);
  useEffect(() => {
    if (repairPreview) document.getElementById("repair-preview")?.scrollIntoView({behavior: "smooth", block: "nearest"});
  }, [repairPreview]);
  const [meta, setMeta] = useState("");
  const [saved, setSaved] = useState<SavedRoster[]>([]);
  const [autoRegenerate, setAutoRegenerate] = useState(false);
  const [autoBusy, setAutoBusy] = useState(false);
  const [regenerationProposal, setRegenerationProposal] = useState<RegenerationProposal | null>(null);
  const [compareLeftId, setCompareLeftId] = useState("");
  const [compareRightId, setCompareRightId] = useState("");
  const [strategy, setStrategy] = useState<Strategy>("maximum_coverage");
  const [draftStrategy, setDraftStrategy] = useState<Strategy | null>(null);
  const [alternatives, setAlternatives] = useState<StrategyPlan[]>([]);
  const [savedComparisonEntries, setSavedComparisonEntries] = useState<Record<string, Entry[]>>({});
  const planSequence = useRef(0);
  const configRequest = useRef(0);
  const configPending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [pod, setPod] = useState("");
  const [brand, setBrand] = useState("");
  const [process, setProcess] = useState("");
  const [editing, setEditing] = useState<Entry | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [adminKey, setAdminKey] = useState("");
  const [sidebar, setSidebar] = useState(false);

  const [year, monthNum] = month.split("-").map(Number);

  const dates = useMemo(() =>
    Array.from({
      length: new Date(year, monthNum, 0).getDate()
    }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
    [month, year, monthNum]
  );

  const monthLabel = new Date(year, monthNum - 1, 1)
    .toLocaleDateString("en", { month: "long", year: "numeric" });

  useEffect(() => {
    let active = true;

    setLoading(true);
    setEntries([]);
    setValidation(null);
    setRepairPreview(null);
    setRegenerationProposal(null);
    setCompareLeftId("");
    setCompareRightId("");
    setAlternatives([]);
    setDraftStrategy(null);
    setStrategy("maximum_coverage");
    setSavedComparisonEntries({});
    configRequest.current += 1;
    if (configPending.current) {
      configPending.current = false;
      setBusy(false);
      setAutoBusy(false);
    }
    setData(null);
    setMeta("");
    setError("");

    Promise.all([
      request<Data>(`/api/data?year=${year}&month=${monthNum}`),
      request<SavedRoster[]>("/api/rosters"),
    ]).then(([details, rosters]) => {
      if (active) {
        setData(details);
        setSaved(rosters);
      }
    }).catch(err => {
      if (active) setError(err.message);
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => { active = false; };
  }, [year, monthNum]);

  const employees = data?.employees || [];
  const brands = data?.brands || [];
  const pods = data?.pods || [];
  const requirements = data?.brand_processes || [];

  const employeeMap = Object.fromEntries(
    employees.map(e => [e.id, e])
  );

  const brandMap = Object.fromEntries(
    brands.map(b => [b.id, b])
  );

  const podMap = Object.fromEntries(
    pods.map(p => [p.id, p])
  );

  const processMap = Object.fromEntries(
    (data?.processes || []).map(p => [p.id, p])
  );

  const requirementMap = Object.fromEntries(
    requirements.map(r => [r.id, r])
  );

  const entryMap = useMemo(() =>
    new Map(entries.map(e => [
      `${e.employee_id}:${e.work_date}`, e
    ])), [entries]);

  const filteredEmployees = employees.filter(e => {
    const matchesQuery = `${e.full_name} ${e.employee_code}`
      .toLowerCase().includes(query.toLowerCase());

    const matchesPod = !pod || e.pod_id === pod;

    const matchesAssignment = (!brand && !process) ||
      (data?.assignments || []).some(a => {
        const r = requirementMap[a.brand_process_id];

        return a.employee_id === e.id && r &&
          (!brand || r.brand_id === brand) &&
          (!process || r.process_id === process);
      });

    return matchesQuery && matchesPod && matchesAssignment;
  });

  const conflicts = [
    ...(validation?.coverage_gaps || []),
    ...(validation?.hard_violations || []),
  ];

  const statusCounts = entries.reduce<Record<string, number>>(
    (acc, entry) => {
      acc[entry.status] = (acc[entry.status] || 0) + 1;
      return acc;
    }, {}
  );

  const allocationCount = entries.reduce(
    (n, e) => n + e.allocations.length, 0
  );


  function requiredOnDate(r: Requirement, day: string) {
    const override = data?.coverage_overrides?.find(o => o.brand_process_id === r.id && o.work_date === day);
    if (override) return override.minimum_staff;
    const b = brandMap[r.brand_id];
    if (!b) return 0;
    const calendar = r.operating_calendar || b.operating_calendar;
    const holiday = data?.holidays.some(h => h.holiday_date === day);
    const sunday = new Date(day + "T00:00:00").getDay() === 0;
    const closed = (holiday && calendar !== "all_days") || (sunday && calendar === "sundays_holidays_off");
    return closed ? 0 : r.minimum_staff;
  }

  async function configurationChanged() {
    const requestId = ++configRequest.current;
    const stillCurrent = () => requestId === configRequest.current;
    const base = entries;
    let checked: Validation | null = null;
    configPending.current = true;
    setBusy(true);
    setAutoBusy(true);
    setError("");
    setNotice("");
    setRepairPreview(null);
    setRegenerationProposal(null);
    setAlternatives([]);
    setDraftStrategy(null);
    setEditing(null);
    try {
      const updated = await request<Data>(`/api/data?year=${year}&month=${monthNum}`);
      if (!stillCurrent()) return;
      setData(updated);
      if (!base.length) {
        setNotice("Configuration updated. Generate a roster for this month when ready.");
        return;
      }
      checked = await request<Validation>("/api/rosters/validate", {
        method: "POST",
        body: JSON.stringify({ year, month: monthNum, entries: base })
      });
      if (!stillCurrent()) return;
      setValidation(checked);
      setMeta("Configuration changed · revalidated");
      if (checked.is_valid) {
        setNotice("Configuration updated. The current roster still satisfies all mandatory rules and coverage.");
        return;
      }
      if (!autoRegenerate) {
        setNotice("Configuration updated. Conflicts detected; review them or generate a revised draft.");
        return;
      }
      setNotice("Configuration changed and invalidated the roster. Generating a reviewed alternative…");
      const result = await request<SolverResult>("/api/rosters/generate", {
        method: "POST",
        body: JSON.stringify({ year, month: monthNum, strategy: "minimum_disruption", baseline_entries: base })
      });
      if (!stillCurrent()) return;
      if (result.strategy !== "minimum_disruption") {
        throw new Error("Backend does not yet support strategy generation. Restart or redeploy the updated backend.");
      }
      if (!result.validation || !result.entries?.length ||
          !["OPTIMAL", "FEASIBLE"].includes(result.solver_status)) {
        setNotice("No alternative draft was returned within the solver limits. The current roster and its conflict report are unchanged.");
        return;
      }
      setRegenerationProposal({
        base,
        baseData: updated,
        month,
        baseline: checked,
        entries: result.entries,
        validation: result.validation,
        solverStatus: result.solver_status,
        mode: result.mode,
      });
      setCompareLeftId("draft");
      setCompareRightId("proposal");
      setNotice("A revised roster is ready to review. Your current draft has not been replaced or saved.");
    } catch (err) {
      if (!stillCurrent()) return;
      if (!checked) setValidation(null);
      setError((err as Error).message);
    } finally {
      if (stillCurrent()) {
        configPending.current = false;
        setBusy(false);
        setAutoBusy(false);
      }
    }
  }

  function regenerationImproves(proposal: RegenerationProposal) {
    const prior = proposal.baseline;
    const next = proposal.validation;
    return next.is_valid || (
      next.hard_violations.length === 0 &&
      next.uncovered_staff_slots <= prior.uncovered_staff_slots &&
      (next.hard_violations.length < prior.hard_violations.length ||
       next.uncovered_staff_slots < prior.uncovered_staff_slots)
    );
  }

  function acceptRegeneratedDraft() {
    const proposal = regenerationProposal;
    if (!proposal || busy) return;
    if (proposal.base !== entries || proposal.baseData !== data ||
        proposal.month !== month || proposal.baseline !== validation) {
      setRegenerationProposal(null);
      setError("Your draft or configuration changed after generation. Please regenerate from the latest configuration.");
      return;
    }
    if (!regenerationImproves(proposal)) {
      setError("The proposed roster is not demonstrably better on mandatory violations and uncovered staff slots.");
      return;
    }
    setEntries(proposal.entries);
    setValidation(proposal.validation);
    setDraftStrategy("minimum_disruption");
    setMeta(`Minimum disruption · ${proposal.solverStatus} · ${proposal.mode}`);
    setRegenerationProposal(null);
    setRepairPreview(null);
    setNotice("Revised roster accepted as the working draft. Save separately to persist it.");
    setPage("Monthly roster");
  }

  function rosterComparisonOptions(): ComparisonPlan[] {
    const options: ComparisonPlan[] = [];
    if (entries.length && validation) {
      options.push({ id: "draft", label: draftStrategy ? `Draft · ${STRATEGIES[draftStrategy].label}` : "Current draft", context: "Current validation · unsaved", validation, entries });
    }
    if (regenerationProposal && regenerationProposal.month === month &&
        regenerationProposal.base === entries && regenerationProposal.baseData === data &&
        regenerationProposal.baseline === validation) {
      options.push({ id: "proposal", label: "Regenerated proposal", context: "Current validation · not applied", validation: regenerationProposal.validation, entries: regenerationProposal.entries });
    }
    options.push(...alternatives.filter(plan => plan.data === data && plan.month === month));
    for (const record of saved) {
      if (!record.roster_month?.startsWith(month) || !record.diagnostics ||
          typeof record.diagnostics.coverage_percentage !== "number" ||
          !Array.isArray(record.diagnostics.hard_violations) ||
          !Array.isArray(record.diagnostics.coverage_gaps)) continue;
      options.push({
        id: record.id,
        label: record.name || `Saved roster ${record.id.slice(0,8)}`,
        context: `Saved snapshot · ${new Date(record.created_at).toLocaleString()}`,
        validation: record.diagnostics,
        entries: savedComparisonEntries[record.id],
      });
    }
    return options;
  }

  function renderRegenerationProposal() {
    const proposal = regenerationProposal;
    if (!proposal) return null;
    const fresh = proposal.base === entries && proposal.baseData === data &&
      proposal.month === month && proposal.baseline === validation;
    const improved = fresh && regenerationImproves(proposal);
    return <section className="card regeneration-card">
      <div className="card-head"><div><h2>Revised roster proposal</h2><p className="muted">{proposal.solverStatus} · {readable(proposal.mode)} · Not saved</p></div><span className="pill">{proposal.validation.is_valid ? "All checks passed" : "Needs attention"}</span></div>
      <div className="regeneration-metrics">
        <div><small>Coverage</small><strong>{proposal.baseline.coverage_percentage}% → {proposal.validation.coverage_percentage}%</strong></div>
        <div><small>Uncovered staff slots</small><strong>{proposal.baseline.uncovered_staff_slots} → {proposal.validation.uncovered_staff_slots}</strong></div>
        <div><small>Mandatory violations</small><strong>{proposal.baseline.hard_violations.length} → {proposal.validation.hard_violations.length}</strong></div>
      </div>
      <p className="muted">{!fresh ? "This proposal is stale because the draft or configuration changed." : improved ? "Review and accept this candidate to make it your working draft. No changes are saved automatically." : "This candidate contains mandatory violations or does not improve the existing conflict totals. Keep your draft or review the remaining conflicts."}</p>
      <div className="actions planning-actions">
        <button className="button" onClick={()=>{setCompareLeftId("draft");setCompareRightId("proposal");setPage("Compare rosters");}}>Compare plans</button>
        <button className="button" onClick={()=>setRegenerationProposal(null)}>Discard proposal</button>
        <button className="button primary" disabled={!improved || busy} onClick={acceptRegeneratedDraft}>Accept revised draft</button>
      </div>
    </section>;
  }

  async function loadComparisonEntries(left: ComparisonPlan, right: ComparisonPlan) {
    setBusy(true);
    setError("");
    try {
      const missing = [left, right].filter(plan => !plan.entries);
      const results = await Promise.all(missing.map(async plan => {
        const record = await request<SavedRoster & {entries: Entry[]}>(`/api/rosters/${plan.id}`);
        return [plan.id, record.entries] as const;
      }));
      setSavedComparisonEntries(previous => ({ ...previous, ...Object.fromEntries(results) }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function entryDifferences(a: Entry[], b: Entry[]) {
    const key = (e: Entry) => `${e.employee_id}:${e.work_date}`;
    const before = new Map(a.map(e => [key(e), e]));
    const after = new Map(b.map(e => [key(e), e]));
    let statusChanges = 0, added = 0, removed = 0, updated = 0;
    const details: {key: string; employee: string; date: string; status: string; added: string[]; removed: string[]; updated: string[]}[] = [];
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(id), next = after.get(id);
      const oldAlloc = new Map((old?.allocations || []).map(item => [item.brand_process_id, item]));
      const newAlloc = new Map((next?.allocations || []).map(item => [item.brand_process_id, item]));
      const newItems = [...newAlloc.values()].filter(item => !oldAlloc.has(item.brand_process_id));
      const removedItems = [...oldAlloc.values()].filter(item => !newAlloc.has(item.brand_process_id));
      const updatedItems = [...newAlloc.values()].filter(item => {
        const prior = oldAlloc.get(item.brand_process_id);
        return prior && (prior.workload_units !== item.workload_units || prior.is_backup !== item.is_backup);
      });
      const changed = old?.status !== next?.status;
      if (changed) statusChanges++;
      added += newItems.length; removed += removedItems.length; updated += updatedItems.length;
      if (changed || newItems.length || removedItems.length || updatedItems.length) {
        const e = next || old!;
        const oldStatus = old ? (STATUS[old.status]?.label || old.status) : "No entry";
        const newStatus = next ? (STATUS[next.status]?.label || next.status) : "No entry";
        const label = (item: Allocation) => requirementMap[item.brand_process_id] ? allocationLabel(item) : item.brand_process_id;
        details.push({key:id, employee:employeeMap[e.employee_id]?.full_name || e.employee_id,
          date:e.work_date, status:changed ? `${oldStatus} → ${newStatus}` : newStatus,
          added:newItems.map(label), removed:removedItems.map(label), updated:updatedItems.map(label)});
      }
    }
    details.sort((x,y)=>x.date.localeCompare(y.date) || x.employee.localeCompare(y.employee));
    return {statusChanges, added, removed, updated, details};
  }

  async function useAlternative(plan: StrategyPlan) {
    if (busy || plan.data !== data || plan.month !== month || plan.validation.hard_violations.length) return;
    const requestId = configRequest.current;
    setBusy(true);
    setError("");
    try {
      const checked = await request<Validation>("/api/rosters/validate", {
        method: "POST", body: JSON.stringify({year, month: monthNum, entries: plan.entries}),
      });
      if (requestId !== configRequest.current) return;
      if (checked.hard_violations.length || checked.uncovered_staff_slots > plan.validation.uncovered_staff_slots) {
        setError("Current server validation found new mandatory issues or worsened coverage. Generate another alternative from the latest configuration.");
        return;
      }
      if (entries.length && validation && data) {
        const previous: StrategyPlan = {
          id: `alternative-${++planSequence.current}`,
          label: draftStrategy ? `Previous draft · ${STRATEGIES[draftStrategy].label}` : "Previous draft",
          context: "Current configuration · unsaved",
          entries, validation, data, month, strategy: draftStrategy, meta,
        };
        setAlternatives(old => [previous, ...old.filter(item => item.id !== plan.id)].slice(0, 6));
      } else {
        setAlternatives(old => old.filter(item => item.id !== plan.id));
      }
      setEntries(plan.entries);
      setValidation(checked);
      setDraftStrategy(plan.strategy);
      setMeta(plan.meta);
      setRepairPreview(null);
      setRegenerationProposal(null);
      setEditing(null);
      setNotice("Selected plan revalidated and adopted as your working draft. Save separately to persist it.");
      setPage("Monthly roster");
    } catch (err) {
      if (requestId === configRequest.current) setError((err as Error).message);
    } finally {
      if (requestId === configRequest.current) setBusy(false);
    }
  }

  function renderRosterComparison() {
    const plans = rosterComparisonOptions();
    const left = plans.find(plan => plan.id === compareLeftId) || plans[0];
    const right = plans.find(plan => plan.id === compareRightId && plan.id !== left?.id) ||
      plans.find(plan => plan.id !== left?.id);
    const changes = left?.entries && right?.entries ? entryDifferences(left.entries, right.entries) : null;
    const candidate = alternatives.find(plan => plan.id === right?.id && plan.data === data && plan.month === month);
    const rows: {label:string; a:number|null; b:number|null; suffix:string; direction:number}[] = left && right ? [
      {label: "Coverage", a: left.validation.coverage_percentage, b: right.validation.coverage_percentage, suffix: "%", direction: 1},
      {label: "Required staff slots", a: left.validation.required_staff_slots, b: right.validation.required_staff_slots, suffix: "", direction: 0},
      {label: "Covered staff slots", a: left.validation.covered_staff_slots, b: right.validation.covered_staff_slots, suffix: "", direction: 1},
      {label: "Uncovered staff slots", a: left.validation.uncovered_staff_slots, b: right.validation.uncovered_staff_slots, suffix: "", direction: -1},
      {label: "Mandatory violations", a: left.validation.hard_violations.length, b: right.validation.hard_violations.length, suffix: "", direction: -1},
      {label: "Coverage gaps", a: left.validation.coverage_gaps.length, b: right.validation.coverage_gaps.length, suffix: "", direction: -1},
      {label: "Workload utilisation spread", a: left.validation.quality?.utilization_spread ?? null, b: right.validation.quality?.utilization_spread ?? null, suffix: " pp", direction: -1},
      {label: "Weekend-off spread (days)", a: left.validation.quality?.weekend_off_spread ?? null, b: right.validation.quality?.weekend_off_spread ?? null, suffix: "", direction: -1},
      {label: "Weighted preference satisfaction", a: left.validation.quality?.preference_satisfaction ?? null, b: right.validation.quality?.preference_satisfaction ?? null, suffix: "%", direction: 1},
      {label: "Backup allocations", a: left.validation.quality?.backup_allocations ?? null, b: right.validation.quality?.backup_allocations ?? null, suffix: "", direction: 0},
      {label: "Backup share", a: left.validation.quality?.backup_percentage ?? null, b: right.validation.quality?.backup_percentage ?? null, suffix: "%", direction: 0},
    ] : [];
    return <>
      {renderRegenerationProposal()}
      <section className="card comparison-card">
        <div className="card-head"><div><h2>Compare roster plans</h2><p className="muted">{monthLabel} · {STRATEGIES[strategy].description}</p></div></div>
        {plans.length < 2 ? <div className="empty"><Layers3 size={32}/><h3>Two roster plans are needed</h3><p>Generate a draft, choose a different strategy above, then generate an alternative. Saved versions also appear here.</p><button className="button" onClick={()=>setPage("Monthly roster")}>Open monthly roster</button></div>
          : <>
            <div className="comparison-selectors">
              <label className="field">Plan A<select value={left?.id || ""} onChange={e=>{setCompareLeftId(e.target.value);if(e.target.value===right?.id)setCompareRightId("");}}>
                {plans.map(plan=><option key={plan.id} value={plan.id}>{plan.label}</option>)}
              </select><small className="muted">{left?.context}</small></label>
              <label className="field">Plan B<select value={right?.id || ""} onChange={e=>setCompareRightId(e.target.value)}>
                {plans.filter(plan=>plan.id!==left?.id).map(plan=><option key={plan.id} value={plan.id}>{plan.label}</option>)}
              </select><small className="muted">{right?.context}</small></label>
            </div>
            <div className="comparison-note">Saved plans use the validation snapshot recorded when they were saved. Plans from different configurations may have different staffing requirements; they have not been revalidated against identical inputs here.</div>
            <div className="table-scroll"><table className="comparison-table"><thead><tr><th>Metric</th><th>Plan A</th><th>Plan B</th><th>Change (B − A)</th></tr></thead>
            <tbody>
              <tr><td>Validation</td><td>{left?.validation.is_valid ? "Valid" : "Needs attention"}</td><td>{right?.validation.is_valid ? "Valid" : "Needs attention"}</td><td>—</td></tr>
              {rows.map(row=>{
                const diff = row.a === null || row.b === null ? null : Number((row.b-row.a).toFixed(2));
                const comparable = left?.validation.required_staff_slots === right?.validation.required_staff_slots;
                const signal = comparable && diff !== null ? diff*row.direction : 0;
                return <tr key={row.label}><td>{row.label}</td><td>{row.a === null ? "—" : row.a.toLocaleString()+row.suffix}</td><td>{row.b === null ? "—" : row.b.toLocaleString()+row.suffix}</td><td className={signal>0?"comparison-positive":signal<0?"comparison-negative":""}>{diff === null ? "—" : (diff>0?"+":"")+diff.toLocaleString()+(row.suffix === "%" || row.suffix === " pp" ? " pp" : "")}</td></tr>;
              })}
            </tbody></table></div>
            <p className="muted">Smaller spreads indicate more even workload and weekend offs. Workload is measured against each employee’s working-day capacity. Preference scores are weighted by configured priority; — means unavailable, no preferences, or a hard-rule violation. Different strategies may trade primary coverage for fairness, and a time-limited feasible result is not proof of optimality.</p>
            {changes ? <div className="strategy-difference">
              <h3>Schedule differences (B − A)</h3>
              <div className="regeneration-metrics">
                <div><small>Changed employee-days</small><strong>{changes.details.length}</strong></div>
                <div><small>Status changes</small><strong>{changes.statusChanges}</strong></div>
                <div><small>Allocations added / removed</small><strong>{changes.added} / {changes.removed}</strong></div>
                <div><small>Allocation details changed</small><strong>{changes.updated}</strong></div>
              </div>
              {changes.details.length ? <details><summary>Inspect affected employees and dates</summary><div className="table-scroll"><table className="comparison-table"><thead><tr><th>Employee</th><th>Date</th><th>Status</th><th>Allocations</th></tr></thead><tbody>
                {changes.details.slice(0,50).map(item=><tr key={item.key}><td>{item.employee}</td><td>{item.date}</td><td>{item.status}</td><td>{item.added.length>0 && <div>+ {item.added.join(", ")}</div>}{item.removed.length>0 && <div>− {item.removed.join(", ")}</div>}{item.updated.length>0 && <div>Updated: {item.updated.join(", ")}</div>}</td></tr>)}
              </tbody></table></div>{changes.details.length>50 && <p className="muted">Showing the first 50 affected employee-days.</p>}</details>
              : <p className="muted">The selected schedules are identical. This can legitimately happen when constraints or objectives favour the same plan.</p>}
            </div> : left && right && <button className="button" disabled={busy} onClick={()=>loadComparisonEntries(left,right)}>Load schedule differences</button>}
            {candidate && <div className="strategy-accept"><p className="muted">{candidate.validation.hard_violations.length ? "This plan has mandatory violations and cannot be adopted." : candidate.validation.uncovered_staff_slots > 0 ? "This is a best-effort plan with uncovered staffing. Review before adopting." : "This plan satisfies mandatory validation. Adopting it only changes your working draft."}</p>
              <button className="button primary" disabled={busy || candidate.validation.hard_violations.length>0} onClick={()=>useAlternative(candidate)}>Use Plan B as draft</button></div>}
          </>}
      </section>
    </>;
  }

  const demandByDay = dates.map(day => {
    const required = requirements.reduce((total,r)=>total+requiredOnDate(r,day),0);
    const shortage = validation?.coverage_gaps.filter(g=>g.date===day)
      .reduce((total,g)=>total+(g.shortage||0),0)||0;
    return {day,required,covered:Math.max(0,required-shortage)};
  });

  const maxDemand = Math.max(1, ...demandByDay.map(d => d.required));
  const maxPodSize = Math.max(1, ...pods.map(p =>
    employees.filter(e => e.pod_id === p.id).length
  ));


  function conflictLabel(c: Conflict) {
    if (c.type === "coverage_gap") return "Staffing shortage";
    if (c.type === "weekly_off") return "Weekly-off quota";
    if (c.type === "overload") return "Workload limit";
    if (c.type === "eligibility") return "Process eligibility";
    if (c.type === "availability") return "Approved absence";
    return readable(c.type || "Scheduling conflict");
  }

  function conflictAdvice(c: Conflict) {
    switch (c.type) {
      case "coverage_gap": return c.backup_candidates?.length
        ? "Review an eligible replacement below. Each assignment is checked against the entire current roster."
        : "No eligible working employee has sufficient free capacity. Review the blocked reasons, reassign an eligible employee, or regenerate the roster.";
      case "weekly_off": return (c.actual ?? 0) > (c.expected ?? 0)
        ? "Convert an extra weekly off in this week to a working day, without changing approved leave."
        : "Give this employee the missing weekly off during the affected week. If no safe day is listed, transfer their work to eligible backups first.";
      case "overload": return "Transfer allocations to eligible employees with spare capacity, until the total workload is within the daily limit. Revalidate coverage.";
      case "eligibility": return "Remove the unqualified allocation and assign the process to an eligible working employee.";
      case "availability": return "Restore the approved absence status and transfer the person's allocations to eligible working staff.";
      case "unexpected_absence": return "Restore a valid working or weekly-off status, or enter an approved absence in Configuration.";
      case "working_on_off": return "Remove allocations from the non-working day and arrange replacement coverage.";
      case "closed_process": return "Remove the allocation; this process is closed on the specified date.";
      case "workload_mismatch": return "Remove and reselect the process using its configured workload units.";
      case "duplicate_allocation": return "Remove the duplicate allocation, keeping one valid assignment for this process.";
      case "missing_entry": case "duplicate_entry": case "invalid_entry": case "invalid_status":
        return "Review this employee/date. Regenerate the roster if the entry is missing, duplicated, or invalid.";
      case "invalid_allocation": return "Remove the unknown process allocation and select an eligible configured process.";
      default: return "Review the affected roster entry and validate the roster after making a correction.";
    }
  }

  function showConflictCell(employeeId: string, day: string) {
    const found = entryMap.get(`${employeeId}:${day}`);
    setRepairPreview(null);
    setPage("Monthly roster");
    setQuery(employeeMap[employeeId]?.full_name || "");
    setPod(""); setBrand(""); setProcess("");
    setEditing(found ? { ...found, allocations: found.allocations.map(a => ({...a})) } : null);
  }

  function showConflictCoverage(c: Conflict) {
    const requirement = c.brand_process_id ? requirementMap[c.brand_process_id] : undefined;
    setRepairPreview(null);
    setPod(""); setQuery("");
    setBrand(requirement?.brand_id || "");
    setProcess(requirement?.process_id || "");
    setPage("Coverage");
  }

  function repairKey(c: Conflict) {
    return JSON.stringify([c.type, c.employee_id || "", c.date || "", c.week_start || "", c.brand_process_id || ""]);
  }

  async function previewConflictRepair(
    c: Conflict,
    employeeId: string,
    day: string,
    action: { newStatus: string } | { assignmentType: string }
  ) {
    if (!validation || busy) return;
    const original = entryMap.get(`${employeeId}:${day}`);
    const person = employeeMap[employeeId];
    if (!original || !person) { setError("The affected roster entry is missing. Refresh or regenerate first."); return; }
    setError(""); setNotice(""); setRepairPreview(null);
    const updated: Entry = { ...original, allocations: original.allocations.map(a => ({...a})), is_manual_override: true };
    let description: string;
    if ("newStatus" in action) {
      const next = action.newStatus;
      if ((original.status !== "working" && original.status !== "weekly_off") ||
          (next !== "working" && next !== "weekly_off") || original.status === next) {
        setError("The proposed weekly-off change is no longer applicable."); return;
      }
      updated.status = next;
      updated.allocations = [];
      description = `${person.full_name} · ${day} → ${STATUS[next]?.label || readable(next)}`;
    } else {
      const requirement = c.brand_process_id ? requirementMap[c.brand_process_id] : undefined;
      if (!requirement || updated.status !== "working" ||
          updated.allocations.some(a => a.brand_process_id === requirement.id) ||
          updated.allocations.reduce((n,a) => n + a.workload_units,0) + requirement.workload_units > person.daily_capacity) {
        setError("This employee no longer has sufficient capacity or is already assigned. Revalidate the roster."); return;
      }
      updated.allocations.push({ brand_process_id: requirement.id, workload_units: requirement.workload_units, is_backup: action.assignmentType !== "primary" });
      description = `Assign ${person.full_name} to ${c.brand || ""} · ${c.process || ""} on ${day}`;
    }
    const nextEntries = entries.map(e =>
      e.employee_id === employeeId && e.work_date === day ? updated : e);
    const old = validation;
    try {
      setBusy(true);
      const checked = await request<Validation>("/api/rosters/validate", {
        method: "POST", body: JSON.stringify({year, month: monthNum, entries: nextEntries})
      });
      // Reject any new mandatory violation or worsened staffing shortage,
      // rather than just trusting a smaller aggregate conflict count.
      const hardCounts = new Map<string,number>();
      old.hard_violations.forEach(item => {
        const key = repairKey(item); hardCounts.set(key, (hardCounts.get(key) || 0) + 1);
      });
      let newHard = false;
      for (const item of checked.hard_violations) {
        const key = repairKey(item), remaining = hardCounts.get(key) || 0;
        if (!remaining) newHard = true;
        hardCounts.set(key, Math.max(0, remaining - 1));
      }
      const oldGaps = new Map(old.coverage_gaps.map(item => [repairKey(item), item.shortage || 0]));
      const worsenedGap = checked.coverage_gaps.some(item => (item.shortage || 0) > (oldGaps.get(repairKey(item)) || 0));
      const counterpart = (c.type === "coverage_gap" ? checked.coverage_gaps : checked.hard_violations)
        .find(item => repairKey(item) === repairKey(c));
      const improved = !counterpart || (c.type === "coverage_gap"
        ? (counterpart.shortage || 0) < (c.shortage || 0)
        : Math.abs((counterpart.actual ?? 0) - (counterpart.expected ?? 0)) <
          Math.abs((c.actual ?? 0) - (c.expected ?? 0)));
      if (newHard || worsenedGap || !improved) {
        setError("Proposed fix rejected: it did not improve the selected conflict without introducing another mandatory issue or coverage shortage.");
        return;
      }
      setRepairPreview({base: entries, baseData: data, month, entries: nextEntries, validation: checked, title: description});
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function applyConflictRepair() {
    if (!repairPreview) return;
    if (repairPreview.base !== entries || repairPreview.baseData !== data || repairPreview.month !== month) {
      setRepairPreview(null);
      setError("The roster or configuration changed after preview. Please preview the repair again.");
      return;
    }
    setEntries(repairPreview.entries);
    setValidation(repairPreview.validation);
    setDraftStrategy(null);
    setMeta("Manual repair · server validated");
    setNotice("Validated repair applied to the draft. Save the roster to persist the changes.");
    setRepairPreview(null);
  }

  async function generate() {
    if (!data || busy || loading) return;
    if (strategy === "minimum_disruption" && !entries.length) {
      setError("Generate or load a baseline roster before choosing minimum disruption.");
      return;
    }
    if (entries.length && !validation) {
      setError("Validate the current draft before generating an alternative.");
      return;
    }
    const requestId = configRequest.current;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await request<SolverResult>(
        "/api/rosters/generate", {
          method: "POST",
          body: JSON.stringify({ year, month: monthNum, strategy,
            ...(strategy === "minimum_disruption" ? {baseline_entries: entries} : {}) }),
        }
      );
      if (requestId !== configRequest.current) return;
      if (result.strategy !== strategy) {
        throw new Error("The backend does not yet support the selected strategy. Restart or redeploy the updated backend.");
      }
      if (!result.validation || !result.entries.length) {
        throw new Error(`No roster returned. Solver: ${result.solver_status}`);
      }
      const description = `${STRATEGIES[strategy].label} · ${result.solver_status} · ${result.mode} · ${result.solve_time_seconds.toFixed(2)}s`;
      if (entries.length && validation) {
        const candidate: StrategyPlan = {
          id: `alternative-${++planSequence.current}`, label: STRATEGIES[strategy].label,
          context: `${result.solver_status} · ${result.solve_time_seconds.toFixed(2)}s · not applied`,
          entries: result.entries, validation: result.validation, strategy, data, month, meta: description,
        };
        setAlternatives(previous => [candidate, ...previous].slice(0, 6));
        setCompareLeftId("draft");
        setCompareRightId(candidate.id);
        setPage("Compare rosters");
        setNotice("Alternative generated. Compare it with your current draft before adopting it.");
      } else {
        setEntries(result.entries);
        setValidation(result.validation);
        setDraftStrategy(strategy);
        setMeta(description);
        setPage("Monthly roster");
        setNotice(result.validation.is_valid ? "Roster generated and validated." : "Best-effort roster generated. Review any conflicts.");
      }
    } catch (err) {
      if (requestId === configRequest.current) setError((err as Error).message);
    } finally {
      if (requestId === configRequest.current) setBusy(false);
    }
  }

  async function validate(next: Entry[] = entries) {
    setBusy(true);
    setValidation(null);
    setError("");

    try {
      const result = await request<Validation>(
        "/api/rosters/validate", {
          method: "POST",
          body: JSON.stringify({
            year, month: monthNum, entries: next
          }),
        }
      );

      setValidation(result);
      setNotice(
        result.is_valid
          ? "All mandatory constraints satisfied."
          : "Roster contains conflicts requiring attention."
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function applyEdit() {
    if (!editing) return;

    const changed = entries.map(e =>
      e.employee_id === editing.employee_id &&
      e.work_date === editing.work_date
        ? { ...editing, is_manual_override: true }
        : e
    );

    setEntries(changed);
    setDraftStrategy(null);
    setMeta("Manually edited");
    setEditing(null);
    await validate(changed);
  }

  async function saveRoster() {
    setBusy(true);
    setError("");

    try {
      const result = await request<{ roster_id: string }>(
        "/api/rosters/save", {
          method: "POST",
          headers: { "X-Admin-Key": adminKey },
          body: JSON.stringify({
            year, month: monthNum, entries
          }),
        }
      );

      setSaved(await request<SavedRoster[]>("/api/rosters"));
      setNotice(`Roster saved successfully.`);
      setSaveOpen(false);
      setAdminKey("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function loadRoster(id: string) {
    if (!id) return;

    setBusy(true);
    setError("");

    try {
      const roster = await request<SavedRoster & { entries: Entry[] }>(
        `/api/rosters/${id}`
      );

      setEntries(roster.entries);
      setDraftStrategy(null);
      setMeta("Saved roster");
      setPage("Monthly roster");

      await validate(roster.entries);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function exportCSV() {
    const escape = (v: string) =>
      `"${v.replaceAll('"', '""')}"`;

    const lines = [
      ["Employee", "Code", "Pod", ...dates].map(escape).join(","),
      ...filteredEmployees.map(e =>
        [
          e.full_name,
          e.employee_code,
          podMap[e.pod_id]?.name || "",
          ...dates.map(d => {
            const entry = entryMap.get(`${e.id}:${d}`);
            return entry ? STATUS[entry.status]?.label || entry.status : "";
          }),
        ].map(escape).join(",")
      ),
    ];

    const url = URL.createObjectURL(
      new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" })
    );

    const link = document.createElement("a");
    link.href = url;
    link.download = `RosterIQ-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function changePage(name: string) {
    setPage(name);
    setQuery("");
    setSidebar(false);
  }

  function allocationLabel(a: Allocation) {
    const r = requirementMap[a.brand_process_id];

    if (!r) return "Unknown process";

    return `${brandMap[r.brand_id]?.name} · ${processMap[r.process_id]?.code}`;
  }

  const editingAssignments = editing
    ? (data?.assignments || []).filter(
        a => a.employee_id === editing.employee_id
      )
    : [];

  function toggleAllocation(a: Assignment) {
    if (!editing) return;

    const exists = editing.allocations.some(
      v => v.brand_process_id === a.brand_process_id
    );

    const r = requirementMap[a.brand_process_id];

    if (!r) return;

    setEditing({
      ...editing,
      allocations: exists
        ? editing.allocations.filter(
            v => v.brand_process_id !== a.brand_process_id
          )
        : [...editing.allocations, {
            brand_process_id: a.brand_process_id,
            workload_units: r.workload_units,
            is_backup: a.assignment_type === "backup",
          }],
    });
  }

  return (
    <div className="app">
      <aside className={`sidebar ${sidebar ? "open" : ""}`}>
        <div className="logo">
          <div className="logo-mark"><CalendarDays size={23} /></div>
          <div><strong>RosterIQ</strong></div>
        </div>

        <div className="nav-label">WORKSPACE</div>

        <nav>
          {NAV.map(({ name, icon: Icon }) => (
            <button key={name}
              className={page === name ? "nav-item active" : "nav-item"}
              onClick={() => changePage(name)}>
              <Icon size={19} /> <span>{name}</span>
              {name === "Conflicts" && conflicts.length > 0 &&
                <span className="nav-count">{conflicts.length}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="connection">
            <span className={`dot ${data ? "online" : ""}`} />
            {data ? "Database connected" : "Connecting"}
          </div>
          <div className="profile">
            <div className="avatar">OM</div>
            <div><strong>Operations Manager</strong><small>Demo workspace</small></div>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button className="mobile-menu" onClick={() => setSidebar(!sidebar)}>
              <Menu size={22} />
            </button>
            Workspace <span>/</span> <strong>{page}</strong>
          </div>

          <div className="top-actions">
            <div className="month-control">
              <CalendarDays size={17} />
              <input type="month" value={month}
                disabled={busy}
                onChange={e => e.target.value && setMonth(e.target.value)} />
            </div>

            <select className="strategy-select" aria-label="Scheduling strategy" title={STRATEGIES[strategy].description}
              value={strategy} disabled={busy || loading || !data}
              onChange={e=>setStrategy(e.target.value as Strategy)}>
              {(Object.keys(STRATEGIES) as Strategy[]).map(id=><option key={id} value={id} disabled={id==="minimum_disruption" && !entries.length}>{STRATEGIES[id].label}</option>)}
            </select>
            <button className="button primary" onClick={generate}
              disabled={busy || loading || !data}>
              {busy ? <RefreshCw className="spin" size={17} /> : <Sparkles size={17} />}
              {busy ? "Processing..." : entries.length ? "Generate alternative" : "Generate roster"}
            </button>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <h1>{page === "Overview" ? "Operations overview" : page}</h1>
              <p>{monthLabel}</p>
            </div>

            {validation &&
              <span className={`pill ${validation.is_valid ? "success" : "danger"}`}>
                {validation.is_valid ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                {validation.is_valid ? "Valid roster" : "Needs attention"}
              </span>}
          </div>

          {error && <div className="alert error"><AlertTriangle size={18}/>{error}
            <button onClick={() => setError("")}><X size={17}/></button></div>}
          {notice && <div className="alert notice"><CheckCircle2 size={18}/>{notice}
            <button onClick={() => setNotice("")}><X size={17}/></button></div>}

          {loading && <div className="card loading">Loading workspace…</div>}

          {!loading && data && <>
            
{page === "Overview" && <>
  <div className="summary-grid">
    <section className="card summary-card">
      <div className="summary-heading">Workforce <UsersRound size={17}/></div>
      <div className="paired-metrics">
        <div><strong>{employees.length}</strong><span>Employees</span></div>
        <div><strong>{brands.length}</strong><span>Brands</span></div>
      </div>
      <div className="summary-foot">{pods.length} operational pods · {requirements.length} process requirements</div>
    </section>
    <section className="card summary-card">
      <div className="summary-heading">Staffing coverage <CheckCircle2 size={17}/></div>
      <div className="summary-value">{validation ? `${validation.coverage_percentage}%` : "—"}</div>
      <div className="coverage-track"><div style={{width: `${validation?.coverage_percentage || 0}%`}}/></div>
      <div className="summary-foot">{validation ? `${validation.covered_staff_slots.toLocaleString()} of ${validation.required_staff_slots.toLocaleString()} staff slots covered` : "Generate a roster to calculate coverage"}</div>
    </section>
    <section className="card summary-card">
      <div className="summary-heading">Roster conflicts <ShieldAlert size={17}/></div>
      <div className="summary-value">{validation ? conflicts.length : "—"}
        {validation?.is_valid && <span className="healthy-label"><CheckCircle2 size={13}/> Valid</span>}
      </div>
      <div className="summary-foot">{validation ? `${allocationCount.toLocaleString()} process allocations` : "Awaiting roster generation"}</div>
      <button className="text-button" onClick={() => changePage("Conflicts")}>View conflicts <ArrowUpRight size={13}/></button>
    </section>
  </div>
  <div className="overview-grid">
    <section className="card">
      <div className="card-head">
        <div><h2>Daily staffing requirements</h2><p className="muted">{monthLabel}</p></div>
        <span className="chart-key"><i/> {validation ? "Covered staff slots" : "Required staff slots"}</span>
      </div>
      <div className="demand-summary">
        <strong>{demandByDay.reduce((total, d) => total + d.required, 0).toLocaleString()}</strong>
        <span>Total required staff slots</span>
      </div>
      <div className="demand-chart">
        {demandByDay.map((d, i) =>
          <div key={d.day} className="demand-column" title={`${d.day}: ${d.required} required${validation ? `, ${d.covered} covered` : ""}`}>
            <div className="demand-bar-area">
              <div className="demand-bar" style={{height: `${100 * d.required / maxDemand}%`}}>
                {validation && <div className="covered-bar" style={{height: `${100 * d.covered / Math.max(d.required, 1)}%`}}/>}
              </div>
            </div>
            <span className="chart-day">{i % 5 === 0 || i === demandByDay.length - 1 ? i + 1 : ""}</span>
          </div>
        )}
      </div>
      <div className="chart-footer"><span>Day of month</span><span>{validation ? "Validated schedule" : "Configured demand"}</span></div>
    </section>
    <section className="card">
      <div className="card-head"><h2>Operational pods</h2><button className="text-button" onClick={() => changePage("Pods")}>View all <ArrowUpRight size={13}/></button></div>
      {pods.map((p, index) => {
        const count = employees.filter(e => e.pod_id === p.id).length;
        const brandCount = brands.filter(b => b.pod_id === p.id).length;
        return <div key={p.id} className="pod-summary-row">
          <div className="pod-summary-title"><strong>{p.name}</strong><span>{count} employees · {brandCount} brands</span></div>
          <div className="track"><div style={{width: `${100 * count / maxPodSize}%`, background: ["#8F9BCB","#91BDD3","#85B8AF","#B4A8D4","#D5B994"][index % 5]}}/></div>
        </div>;
      })}
    </section>
  </div>
  <div className="overview-grid">
    <section className="card">
      <div className="card-head"><h2>Roster breakdown</h2><span className="muted">{entries.length} employee-days</span></div>
      {entries.length ? <>
        <div className="stacked-status">{Object.entries(statusCounts).map(([status, count]) =>
          <div key={status} className={`status-segment ${status}`} style={{width: `${100 * count / entries.length}%`}} title={`${STATUS[status]?.label}: ${count}`}/>
        )}</div>
        {Object.entries(statusCounts).map(([status, count]) => <div className="status-line" key={status}><span className={`legend-dot ${status}`}/><span>{STATUS[status]?.label || status}</span><strong>{count.toLocaleString()}</strong></div>)}
        <div className="solver-meta">{meta}</div>
      </> : <div className="compact-empty">
        <CalendarDays size={24}/><h3>No monthly roster yet</h3><p>Generate a roster to view the breakdown.</p><button className="button primary" onClick={generate} disabled={busy}>Generate roster</button>
      </div>}
    </section>
    <section className="card">
      <div className="card-head"><h2>Scheduled absences & holidays</h2><button className="text-button" onClick={() => changePage("Leave & holidays")}>View all <ArrowUpRight size={13}/></button></div>
      {data.holidays.map(h => <div className="event-row" key={h.id}><div className="event-icon"><CalendarDays size={15}/></div><div><strong>{h.name}</strong><small>Public holiday</small></div><span>{h.holiday_date}</span></div>)}
      {data.leaves.slice(0, 5).map(l => <div className="event-row" key={l.id}><div className="event-icon leave-icon"><CalendarCheck size={15}/></div><div><strong>{employeeMap[l.employee_id]?.full_name}</strong><small>{readable(l.leave_type)}</small></div><span>{l.start_date.slice(5)} – {l.end_date.slice(5)}</span></div>)}
      {!data.holidays.length && !data.leaves.length && <p className="muted">No scheduled absences or holidays.</p>}
    </section>
  </div>
</>}

            {page === "Monthly roster" && <section className="card roster-card">
              <div className="card-head">
                <div><h2>{monthLabel} roster</h2><p className="muted">{meta || "Monthly scheduling"} · {entries.length} employee-days</p></div>
                <div className="actions">
                  <select defaultValue="" disabled={busy} onChange={e => { loadRoster(e.target.value); e.target.value = ""; }}>
                    <option value="">Load saved roster</option>
                    {saved.filter(r => r.roster_month.startsWith(month)).map(r =>
                      <option value={r.id} key={r.id}>{r.name} · {new Date(r.created_at).toLocaleString()}</option>
                    )}
                  </select>

                  <button className="button" disabled={!entries.length || busy} onClick={() => validate()}>
                    <CheckCircle2 size={16}/> Validate
                  </button>
                  <button className="button" disabled={!entries.length || busy} onClick={exportCSV}>
                    <Download size={16}/> CSV
                  </button>
                  <button className="button primary" disabled={!entries.length || busy} onClick={() => setSaveOpen(true)}>
                    <Save size={16}/> Save
                  </button>
                </div>
              </div>

              <div className="filters">
                <label className="search"><Search size={17}/>
                  <input placeholder="Search employees..." value={query} onChange={e => setQuery(e.target.value)}/>
                </label>

                <select value={pod} onChange={e => setPod(e.target.value)}>
                  <option value="">All pods</option>{pods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>

                <select value={brand} onChange={e => setBrand(e.target.value)}>
                  <option value="">All brands</option>{brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>

                <select value={process} onChange={e => setProcess(e.target.value)}>
                  <option value="">All processes</option>{data.processes.map(p => <option key={p.id} value={p.id}>{p.code}</option>)}
                </select>
              </div>

              <div className="legend">
                {Object.entries(STATUS).map(([status, info]) =>
                  <span key={status}><i className={`legend-dot ${status}`}/>{info.short} — {info.label}</span>
                )}
              </div>

              <div className="roster-scroll">
                <table className="roster-table">
                  <thead>
                    <tr><th className="employee-col">Employee</th>
                      {dates.map(d => {
                        const day = new Date(`${d}T00:00:00`);
                        return <th key={d} className={day.getDay() === 0 ? "weekend" : ""}>
                          <small>{day.toLocaleDateString("en", { weekday: "short" })}</small>
                          <strong>{day.getDate()}</strong>
                        </th>;
                      })}
                    </tr>
                  </thead>

                  <tbody>
                    {filteredEmployees.map(e =>
                      <tr key={e.id}>
                        <td className="employee-col">
                          <div className="person">
                            <div className="avatar">{initials(e.full_name)}</div>
                            <div><strong>{e.full_name}</strong><small>{e.employee_code} · {podMap[e.pod_id]?.name}</small></div>
                          </div>
                        </td>

                        {dates.map(d => {
                          const entry = entryMap.get(`${e.id}:${d}`);

                          return <td key={d}>
                            {entry ?
                              <button className={`roster-cell ${entry.status}`}
                                disabled={busy}
                                title={`${STATUS[entry.status]?.label}\n${entry.allocations.map(allocationLabel).join("\n")}`}
                                onClick={() => setEditing({ ...entry, allocations: [...entry.allocations] })}>
                                {STATUS[entry.status]?.short}
                                {entry.status === "working" && entry.allocations.length > 0 &&
                                  <small>{entry.allocations.length}</small>}
                              </button>
                              : <span className="blank-cell">–</span>}
                          </td>;
                        })}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="table-footer">
                {filteredEmployees.length} employees · Brand and process filters show eligible employees
              </div>
            </section>}

            {page === "Configuration" && <>
              <section className="card auto-planning-card">
                <div className="card-head"><h2>Roster response to configuration changes</h2></div>
                <label className="auto-regenerate-toggle"><input type="checkbox" checked={autoRegenerate} disabled={autoBusy || busy} onChange={e=>setAutoRegenerate(e.target.checked)}/><span><strong>Automatically generate a revised draft when changes create conflicts</strong><small>Revalidate first; if the roster is invalid, run the solver. You'll review the proposed schedule before replacing your draft. Saves remain manual.</small></span></label>
                {autoBusy && <p className="muted" role="status">Updating configuration and checking the roster…</p>}
              </section>
              {renderRegenerationProposal()}
              <Management onChanged={configurationChanged}/>
            </>}
            {page === "Compare rosters" && renderRosterComparison()}
            {page === "Coverage" && <section className="card roster-card">
              <div className="card-head"><div><h2>Daily process coverage</h2><p className="muted">Assigned / required staff · {monthLabel}</p></div></div>
              {!validation && <p className="muted">Generate or validate a roster to see assigned staffing. Requirements are shown below.</p>}
              {!!validation?.hard_violations.length && <p className="alert error">Mandatory violations remain. Coverage counts are provisional.</p>}
              <div className="filters">
                <select value={pod} onChange={e=>setPod(e.target.value)}><option value="">All pods</option>{pods.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <select value={brand} onChange={e=>setBrand(e.target.value)}><option value="">All brands</option>{brands.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>
                <select value={process} onChange={e=>setProcess(e.target.value)}><option value="">All processes</option>{data.processes.map(p=><option key={p.id} value={p.id}>{p.code}</option>)}</select>
              </div>
              <div className="roster-scroll"><table className="roster-table coverage-table"><thead><tr><th className="employee-col">Brand / Process</th>{dates.map(d=><th key={d}><small>{new Date(d+"T00:00:00").toLocaleDateString("en",{weekday:"short"})}</small><strong>{Number(d.slice(-2))}</strong></th>)}</tr></thead><tbody>
                {requirements.filter(r=>(!brand||r.brand_id===brand)&&(!process||r.process_id===process)&&(!pod||brandMap[r.brand_id]?.pod_id===pod)).map(r=><tr key={r.id}><td className="employee-col"><strong>{brandMap[r.brand_id]?.name}</strong><small className="coverage-process">{processMap[r.process_id]?.code}</small></td>{dates.map(d=>{
                  const required=requiredOnDate(r,d);
                  const missing=validation?.coverage_gaps.find(g=>g.brand_process_id===r.id&&g.date===d)?.shortage||0;
                  return <td key={d}><span className={`coverage-cell ${!required?"weekly_off":!validation?"coverage-pending":missing?"unavailable":"working"}`}>{!required?"—":validation?`${Math.max(0,required-missing)}/${required}`:`–/${required}`}</span></td>;
                })}</tr>)}
              </tbody></table></div>
              <div className="legend"><span><i className="legend-dot working"/> Covered</span><span><i className="legend-dot unavailable"/> Shortage</span><span><i className="legend-dot weekly_off"/> Closed</span></div>
            </section>}
            {page === "Employees" && <section className="card">
              <div className="card-head"><h2>Employee directory</h2><span className="pill">{employees.length} employees</span></div>
              <label className="search standalone"><Search size={17}/><input placeholder="Search employees" value={query} onChange={e => setQuery(e.target.value)}/></label>
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>Employee</th><th>Code</th><th>Pod</th><th>Role</th><th>Capacity</th><th>Weekly offs</th></tr></thead>
                  <tbody>{employees.filter(e => `${e.full_name} ${e.employee_code}`.toLowerCase().includes(query.toLowerCase())).map(e =>
                    <tr key={e.id}>
                      <td><div className="person"><div className="avatar">{initials(e.full_name)}</div><strong>{e.full_name}</strong></div></td>
                      <td>{e.employee_code}</td><td>{podMap[e.pod_id]?.name}</td>
                      <td><span className="pill">{readable(e.role)}</span></td><td>{e.daily_capacity} units</td><td>{e.weekly_offs}</td>
                    </tr>
                  )}</tbody>
                </table>
              </div>
            </section>}

            {page === "Brands" && <div className="brand-grid">
              {brands.map(b =>
                <section className="card brand-card" key={b.id}>
                  <div className="brand-icon"><Building2 size={22}/></div>
                  <h2>{b.name}</h2><p className="muted">{podMap[b.pod_id]?.name}</p>
                  <span className="pill">{readable(b.operating_calendar)}</span>
                  <div className="process-list">
                    {requirements.filter(r => r.brand_id === b.id).map(r =>
                      <div key={r.id}><strong>{processMap[r.process_id]?.code}</strong><span>{r.minimum_staff} staff · {r.workload_units} units</span></div>
                    )}
                  </div>
                </section>
              )}
            </div>}

            {page === "Pods" && <div className="brand-grid">
              {pods.map(p => <section className="card" key={p.id}>
                <div className="brand-icon"><Layers3 size={23}/></div>
                <h2>{p.name}</h2><p className="muted">{p.description}</p>
                <div className="status-line"><span>Pod lead</span><strong>{employeeMap[p.lead_id]?.full_name || "Unassigned"}</strong></div>
                <div className="status-line"><span>Employees</span><strong>{employees.filter(e => e.pod_id === p.id).length}</strong></div>
                <div className="status-line"><span>Brands</span><strong>{brands.filter(b => b.pod_id === p.id).length}</strong></div>
              </section>)}
            </div>}

            {page === "Leave & holidays" && <>
              <section className="card">
                <div className="card-head"><h2>Approved leave and unavailability</h2><span className="pill">{data.leaves.length} records</span></div>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>Employee</th><th>Start date</th><th>End date</th><th>Type</th><th>Status</th></tr></thead>
                    <tbody>{data.leaves.map(l => <tr key={l.id}>
                      <td>{employeeMap[l.employee_id]?.full_name}</td><td>{l.start_date}</td><td>{l.end_date}</td>
                      <td>{readable(l.leave_type)}</td><td><span className="pill success">{l.status}</span></td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </section>
              <section className="card">
                <div className="card-head"><h2>Public holidays</h2></div>
                {data.holidays.map(h => <div className="status-line" key={h.id}><strong>{h.name}</strong><span className="push-right">{h.holiday_date}</span></div>)}
                {!data.holidays.length && <p>No holidays this month.</p>}
              </section>
            </>}

            {page === "Conflicts" && <section className="card conflict-centre">
              <div className="card-head"><div><h2>Conflict centre</h2><p className="muted">Review the affected entries and validate corrections before applying them.</p></div><span className="pill">{conflicts.length} {conflicts.length === 1 ? "issue" : "issues"}</span></div>
              {repairPreview && <div id="repair-preview" className="repair-preview">
                <div><strong><CheckCircle2 size={17}/> Server-validated proposal</strong><p>{repairPreview.title}</p>
                  <p className="muted">Uncovered slots: {validation?.uncovered_staff_slots ?? 0} → {repairPreview.validation.uncovered_staff_slots} · Mandatory violations: {validation?.hard_violations.length ?? 0} → {repairPreview.validation.hard_violations.length}</p>
                  <small>Changes apply to the draft only. Save separately to persist.</small></div>
                <div className="repair-actions"><button className="button" onClick={()=>setRepairPreview(null)}>Cancel</button><button className="button primary" disabled={busy} onClick={applyConflictRepair}>Apply validated fix</button></div>
              </div>}
              {!validation ? <div className="empty"><ShieldAlert size={36}/><h3>No validation results</h3><p>Generate or validate a roster first.</p></div>
                : conflicts.length === 0 ? <div className="empty positive"><CheckCircle2 size={44}/><h3>All constraints satisfied</h3><p>No coverage gaps or mandatory scheduling violations detected.</p></div>
                : conflicts.map((c, index) => {
                  const employee = c.employee_id ? employeeMap[c.employee_id] : undefined;
                  const personName = c.employee_name || employee?.full_name;
                  const requirement = c.brand_process_id ? requirementMap[c.brand_process_id] : undefined;
                  const units = c.workload_units ?? requirement?.workload_units;
                  const rule = typeof c.expected === "number" ? c.expected : c.required;
                  const focusDay = c.date || c.week_start;
                  return <article className="conflict-detail" key={`${repairKey(c)}-${index}`}>
                    <div className="conflict-title"><AlertTriangle size={20}/><div><span className="conflict-kind">{conflictLabel(c)}</span><h3>{c.message}</h3>
                      <div className="muted conflict-context">{[personName, employee?.employee_code, employee ? podMap[employee.pod_id]?.name : undefined, c.date, c.week_start ? `${c.week_start} – ${c.week_end || "week end"}` : undefined, c.brand, c.process].filter(Boolean).join(" · ") || "Roster-level issue"}</div></div>
                      <span className="conflict-severity">{c.type === "coverage_gap" ? "Coverage" : "Mandatory rule"}</span></div>
                    <div className="conflict-metrics">
                      {rule !== undefined && <div><small>{c.type === "overload" ? "Capacity (units)" : "Required"}</small><strong>{rule}</strong></div>}
                      {c.actual !== undefined && <div><small>{c.type === "overload" ? "Workload (units)" : "Actual"}</small><strong>{c.actual}</strong></div>}
                      {c.shortage !== undefined && <div><small>Missing staff</small><strong>{c.shortage}</strong></div>}
                      {c.type === "weekly_off" && c.expected !== undefined && c.actual !== undefined && <div><small>{c.actual > c.expected ? "Extra weekly offs" : "Missing weekly offs"}</small><strong>{Math.abs(c.actual-c.expected)}</strong></div>}
                      {c.expected_status && <div><small>Expected status</small><strong>{STATUS[c.expected_status]?.label || readable(c.expected_status)}</strong></div>}
                      {c.actual_status && <div><small>Actual status</small><strong>{STATUS[c.actual_status]?.label || readable(c.actual_status)}</strong></div>}
                      {c.type === "coverage_gap" && units !== undefined && <div><small>Units per assignment</small><strong>{units}</strong></div>}
                    </div>
                    <div className="conflict-advice"><strong>Recommended action</strong><p>{conflictAdvice(c)}</p></div>
                    {c.backup_candidates?.length ? <div className="repair-candidates">
                      {c.backup_candidates.map(candidate => <div className="repair-candidate" key={candidate.employee_id || candidate.name}>
                        <div><strong>{candidate.name}</strong><small>{readable(candidate.assignment_type || "eligible")} · {candidate.remaining_capacity} units available{units !== undefined ? ` · ${candidate.remaining_capacity-units} after assignment` : ""}</small></div>
                        <div className="repair-actions"><button className="button" disabled={!c.date || !candidate.employee_id || busy} onClick={()=>c.date && showConflictCell(candidate.employee_id,c.date)}>View cell</button>
                        <button className="button primary" disabled={!c.date || !candidate.employee_id || busy} onClick={()=>c.date && previewConflictRepair(c,candidate.employee_id,c.date,{assignmentType:candidate.assignment_type})}>Preview fix</button></div>
                      </div>)}
                    </div> : null}
                    {c.blocked_candidates && Object.keys(c.blocked_candidates).length > 0 && <p className="muted">Other eligible employees blocked: {Object.entries(c.blocked_candidates).map(([reason,count])=>`${count} ${readable(reason)}`).join(" · ")}</p>}
                    {c.repair_options?.length ? <div className="repair-candidates">
                      {c.repair_options.map(option => <div className="repair-candidate" key={option.date}>
                        <div><strong>{option.date} · {STATUS[option.new_status]?.label || readable(option.new_status)}</strong><small>{option.reason}</small></div>
                        <div className="repair-actions"><button className="button" disabled={!c.employee_id || busy} onClick={()=>c.employee_id && showConflictCell(c.employee_id,option.date)}>View cell</button>
                        <button className="button primary" disabled={!c.employee_id || busy} onClick={()=>c.employee_id && previewConflictRepair(c,c.employee_id,option.date,{newStatus:option.new_status})}>Preview fix</button></div>
                      </div>)}
                    </div> : null}
                    <div className="repair-actions conflict-footer">
                      {c.employee_id && focusDay && <button className="button" disabled={busy} onClick={()=>showConflictCell(c.employee_id!,focusDay)}>View in roster <ArrowUpRight size={13}/></button>}
                      {c.type === "coverage_gap" && <button className="button" disabled={busy} onClick={()=>showConflictCoverage(c)}>View process coverage <ArrowUpRight size={13}/></button>}
                    </div>
                  </article>;
                })}
            </section>}
          </>}
        </div>
      </main>

      {editing && <div className="overlay" onClick={() => setEditing(null)}>
        <div className="drawer" onClick={e => e.stopPropagation()}>
          <div className="card-head">
            <div><h2>Edit allocation</h2><p className="muted">{employeeMap[editing.employee_id]?.full_name} · {editing.work_date}</p></div>
            <button className="icon-button" onClick={() => setEditing(null)}><X size={22}/></button>
          </div>

          <label className="field">Working status
            <select value={editing.status} onChange={e => setEditing({
              ...editing, status: e.target.value,
              allocations: e.target.value === "working" ? editing.allocations : [],
            })}>
              {Object.entries(STATUS).map(([v, s]) => <option key={v} value={v}>{s.label}</option>)}
            </select>
          </label>

          <div className="capacity-summary">
            Workload: {editing.allocations.reduce((n, a) => n + a.workload_units, 0)} / {employeeMap[editing.employee_id]?.daily_capacity} units
          </div>

          {editing.status === "working" && <>
            <h3>Eligible processes</h3>
            <div className="allocation-list">
              {editingAssignments.map(a => {
                const r = requirementMap[a.brand_process_id];
                if (!r) return null;

                return <label className="allocation-option" key={a.brand_process_id}>
                  <input type="checkbox" checked={editing.allocations.some(v => v.brand_process_id === a.brand_process_id)} onChange={() => toggleAllocation(a)}/>
                  <div><strong>{brandMap[r.brand_id]?.name} · {processMap[r.process_id]?.code}</strong><small>{r.workload_units} units · {a.assignment_type}</small></div>
                </label>;
              })}
            </div>
          </>}

          <button className="button primary wide" onClick={applyEdit}>Apply and validate changes</button>
        </div>
      </div>}

      {saveOpen && <div className="overlay modal-overlay" onClick={() => !busy && setSaveOpen(false)}>
        <div className="card modal" onClick={e => e.stopPropagation()}>
          <div className="card-head"><h2>Save roster</h2><LockKeyhole size={20}/></div>
          <p className="muted">Enter your backend administrative key to save this roster to Supabase.</p>
          <label className="field">Administrative key
            <input type="password" value={adminKey} onChange={e => setAdminKey(e.target.value)} autoComplete="off"/>
          </label>
          {error && <p className="error-text">{error}</p>}
          <div className="actions">
            <button className="button" disabled={busy} onClick={() => { setSaveOpen(false); setAdminKey(""); }}>Cancel</button>
            <button className="button primary" disabled={!adminKey || busy} onClick={saveRoster}>{busy ? "Saving..." : "Save roster"}</button>
          </div>
        </div>
      </div>}
    </div>
  );
}
