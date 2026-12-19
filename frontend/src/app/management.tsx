"use client";

import { useState } from "react";
import { Plus, Search, Pencil, X, LockKeyhole, Trash2, ChevronLeft, ChevronRight } from "lucide-react";

type Scalar = string | number | boolean | null;
type Row = Record<string, Scalar> & { id: string };
type Config = Record<string, Row[]>;
type Field = {
  key: string; label: string; kind?: "text" | "number" | "date" | "boolean" | "select";
  lookup?: string; options?: string[]; optional?: boolean; initial?: Scalar;
  min?: number; max?: number;
};
type Section = { key: string; label: string; fields: Field[]; removable?: boolean };

const calendars = ["all_days", "holidays_off", "sundays_holidays_off"];
const field = (key: string, label: string, options: Omit<Field, "key" | "label"> = {}): Field => ({ key, label, ...options });
const ref = (key: string, label: string, lookup: string, optional = false): Field =>
  field(key, label, {kind:"select", lookup, optional});
const active = field("is_active", "Active", {kind:"boolean", initial:true});

const sections: Section[] = [
  {key:"employees", label:"Employees", removable:true, fields:[
    field("employee_code","Employee code"),field("full_name","Full name"),
    ref("pod_id","Pod","pods"),field("role","Role",{kind:"select",options:["associate","pod_lead","manager"],initial:"associate"}),
    field("daily_capacity","Daily capacity",{kind:"number",min:1,initial:8}),
    field("weekly_offs","Weekly offs",{kind:"number",min:1,max:6,initial:1}),active
  ]},
  {key:"pods",label:"Pods",fields:[field("name","Name"),field("description","Description",{optional:true}),ref("lead_id","Pod lead","employees",true)]},
  {key:"brands",label:"Brands",removable:true,fields:[field("name","Brand name"),ref("pod_id","Pod","pods"),field("operating_calendar","Operating calendar",{kind:"select",options:calendars,initial:"all_days"}),active]},
  {key:"processes",label:"Processes",fields:[field("code","Code"),field("name","Name"),field("description","Description",{optional:true})]},
  {key:"brand_processes",label:"Process rules",removable:true,fields:[
    ref("brand_id","Brand","brands"),ref("process_id","Process","processes"),
    field("minimum_staff","Minimum staff",{kind:"number",min:0,initial:1}),
    field("workload_units","Workload per person",{kind:"number",min:1,initial:2}),
    field("operating_calendar","Calendar override",{kind:"select",options:calendars,optional:true}),active
  ]},
  {key:"assignments",label:"Assignments",removable:true,fields:[
    ref("employee_id","Employee","employees"),ref("brand_process_id","Brand / process","brand_processes"),
    field("assignment_type","Role",{kind:"select",options:["primary","backup"],initial:"primary"}),
    field("proficiency","Proficiency",{kind:"number",min:1,max:5,initial:3}),active
  ]},
  {key:"leaves",label:"Leave & availability",removable:true,fields:[
    ref("employee_id","Employee","employees"),field("start_date","Start date",{kind:"date"}),field("end_date","End date",{kind:"date"}),
    field("leave_type","Type",{kind:"select",options:["casual","sick","earned","comp_off","unavailable"],initial:"casual"}),
    field("status","Approval",{kind:"select",options:["approved","pending","rejected"],initial:"approved"}),field("reason","Reason",{optional:true})
  ]},
  {key:"holidays",label:"Holidays",removable:true,fields:[field("holiday_date","Date",{kind:"date"}),field("name","Holiday")]},
  {key:"preferences",label:"Preferences",removable:true,fields:[ref("employee_id","Employee","employees"),field("preferred_date","Date",{kind:"date"}),field("preference_type","Preference",{kind:"select",options:["prefer_off","prefer_work"],initial:"prefer_off"}),field("priority","Priority",{kind:"number",min:1,max:5,initial:3})]},
  {key:"coverage_overrides",label:"Daily coverage",removable:true,fields:[ref("brand_process_id","Brand / process","brand_processes"),field("work_date","Date",{kind:"date"}),field("minimum_staff","Minimum staff",{kind:"number",min:0,initial:1})]},
];

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const readable = (v: Scalar) => v === null || v === "" ? "—" : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v).replaceAll("_"," ");

export default function Management({onChanged}: {onChanged: () => Promise<void>}) {
  const [key,setKey] = useState("");
  const [config,setConfig] = useState<Config|null>(null);
  const [tab,setTab] = useState("assignments");
  const [query,setQuery] = useState("");
  const [page,setPage] = useState(0);
  const [draft,setDraft] = useState<Record<string,Scalar>|null>(null);
  const [editId,setEditId] = useState<string|null>(null);
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);

  const section = sections.find(s => s.key === tab)!;

  async function api(path: string, method="GET", payload?: Record<string,Scalar>) {
    const response = await fetch(API + "/api/manage" + path, {
      method, headers: {"Content-Type":"application/json","X-Admin-Key":key},
      ...(payload ? {body:JSON.stringify(payload)} : {})
    });
    const body = await response.json();
    if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Request failed");
    return body;
  }

  function labelFor(table: string, row: Row): string {
    if (table === "brand_processes") {
      const brand = config?.brands.find(b => b.id === row.brand_id);
      const process = config?.processes.find(p => p.id === row.process_id);
      return `${brand?.name || "Brand"} · ${process?.code || "Process"}`;
    }
    return String(row.full_name || row.name || row.code || row.id);
  }

  function display(f: Field, row: Row): string {
    if (f.lookup) {
      const item = config?.[f.lookup]?.find(x => x.id === row[f.key]);
      return item ? labelFor(f.lookup,item) : "—";
    }
    return readable(row[f.key] ?? null);
  }

  async function unlock() {
    setBusy(true);setError("");
    try {setConfig(await api(""));}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }

  function open(row?: Row) {
    setError("");setMessage("");setEditId(row?.id || null);
    setDraft(Object.fromEntries(section.fields.map(f => [
      f.key, row ? row[f.key] ?? null : f.initial ?? (f.optional ? null : f.kind === "number" ? f.min ?? 0 : f.kind === "boolean" ? false : "")
    ])));
  }

  async function save() {
    if (!draft) return;
    for (const f of section.fields) {
      const value=draft[f.key];
      if (!f.optional && (value === "" || value === null)) {
        setError(f.label + " is required");return;
      }
      if (f.kind === "number" && value !== null && (
        typeof value !== "number" || !Number.isInteger(value) ||
        value < (f.min ?? 0) || value > (f.max ?? 10000))) {
        setError("Invalid "+f.label);return;
      }
    }
    setBusy(true);setError("");
    try {
      await api("/"+tab+(editId ? "/"+editId : ""), editId ? "PATCH" : "POST",draft);
      setDraft(null);setMessage("Configuration updated.");
      setConfig(await api(""));
      await onChanged();
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }

  async function remove(row:Row) {
    if (!window.confirm("Remove this record from scheduling?")) return;
    setBusy(true);setError("");
    try {
      await api("/"+tab+"/"+row.id,"DELETE");
      setConfig(await api(""));
      setMessage("Record removed from scheduling.");
      await onChanged();
    } catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }

  if (!config) return <section className="card admin-unlock">
    <LockKeyhole size={25}/><h2>Configuration access</h2>
    <p className="muted">Enter your administrative key to edit scheduling inputs.</p>
    <label className="field">Administrative key<input type="password" value={key} onChange={e=>setKey(e.target.value)} autoComplete="off" onKeyDown={e=>{if(e.key==="Enter" && key && !busy) unlock();}}/></label>
    {error && <p className="error-text">{error}</p>}
    <button className="button primary" onClick={unlock} disabled={!key || busy}>{busy?"Checking…":"Continue"}</button>
  </section>;

  const rows = (config[tab] || []).filter(row => section.fields.map(f=>display(f,row)).join(" ").toLowerCase().includes(query.toLowerCase()));
  const size=20;

  return <>
    <section className="card management-card">
      <div className="card-head"><h2>Scheduling configuration</h2><button className="button" onClick={()=>{setConfig(null);setKey("");setDraft(null);setError("");}}>Lock</button></div>
      <div className="management-tabs">
        {sections.map(s=><button key={s.key} className={tab===s.key?"selected":""} disabled={busy} onClick={()=>{setTab(s.key);setPage(0);setQuery("");setMessage("");setError("");}}>{s.label}</button>)}
      </div>
      <div className="card-head management-toolbar">
        <div><h2>{section.label}</h2><p className="muted">{rows.length} records</p></div>
        <div className="actions">
          <label className="search"><Search size={15}/><input value={query} placeholder="Filter records..." onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label>
          <button className="button primary" disabled={busy} onClick={()=>open()}><Plus size={15}/> Add record</button>
        </div>
      </div>
      {tab==="coverage_overrides" && <p className="muted">Date-specific minimums override the usual calendar. Set zero to close the process on that date.</p>}
      {tab==="brand_processes" && <p className="muted">A blank calendar uses the brand's operating calendar.</p>}
      {message && <p className="alert notice">{message}</p>}
      {error && !draft && <p className="alert error">{error}</p>}
      <div className="table-scroll"><table className="data-table">
        <thead><tr>{section.fields.map(f=><th key={f.key}>{f.label}</th>)}<th>Actions</th></tr></thead>
        <tbody>{rows.slice(page*size,(page+1)*size).map(row=><tr key={row.id}>
          {section.fields.map(f=><td key={f.key}>{display(f,row)}</td>)}
          <td><div className="actions"><button className="button" disabled={busy} title="Edit record" onClick={()=>open(row)}><Pencil size={14}/></button>
          {section.removable && <button className="button" disabled={busy || row.is_active===false} title="Remove from scheduling" onClick={()=>remove(row)}><Trash2 size={14}/></button>}</div></td>
        </tr>)}</tbody>
      </table></div>
      {rows.length===0 && <p className="muted">No matching records.</p>}
      <div className="table-footer management-footer"><span>Page {page+1} of {Math.max(1,Math.ceil(rows.length/size))}</span><div className="actions"><button className="button" disabled={page===0} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={15}/></button><button className="button" disabled={(page+1)*size>=rows.length} onClick={()=>setPage(p=>p+1)}><ChevronRight size={15}/></button></div></div>
    </section>
    {draft && <div className="overlay" onClick={()=>!busy && setDraft(null)}><div className="drawer" onClick={e=>e.stopPropagation()}>
      <div className="card-head"><h2>{editId?"Edit record":"Add record"} · {section.label}</h2><button className="icon-button" disabled={busy} onClick={()=>setDraft(null)}><X size={20}/></button></div>
      {section.fields.map(f=><label className="field" key={f.key}>{f.label}
        {f.kind==="select" ? <select value={String(draft[f.key]??"")} onChange={e=>setDraft({...draft,[f.key]:e.target.value || (f.optional?null:"")})}>
          <option value="">{f.optional ? "None / inherit" : "Choose..."}</option>
          {f.lookup ? (config[f.lookup]||[]).map(row=><option key={row.id} value={row.id}>{labelFor(f.lookup!,row)}</option>) :
            f.options?.map(option=><option key={option} value={option}>{readable(option)}</option>)}
        </select> : f.kind==="boolean" ?
          <input type="checkbox" checked={Boolean(draft[f.key])} onChange={e=>setDraft({...draft,[f.key]:e.target.checked})}/> :
          <input type={f.kind==="number"?"number":f.kind==="date"?"date":"text"} min={f.min} max={f.max} value={String(draft[f.key]??"")} onChange={e=>setDraft({...draft,[f.key]: f.kind==="number"?(e.target.value===""?null:Number(e.target.value)):(e.target.value || (f.optional?null:""))})}/>}
      </label>)}
      {error && <p className="error-text">{error}</p>}
      <button className="button primary wide" disabled={busy} onClick={save}>{busy?"Saving…":"Save changes"}</button>
    </div></div>}
  </>;
}
