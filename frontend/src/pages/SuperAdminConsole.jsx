import React, { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, Building2, ChartNoAxesCombined, ChevronDown, Download, FileClock, LayoutDashboard, Moon, Plus, Settings, Shield, Sun, UserRoundCog, Users, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../components/AuthProvider";
import { AppSidebar } from "../components/AppSidebar";
import { apiFetch } from "../lib/api";
import { cn } from "../lib/utils";

const NAV = [
  { label: "Overview", icon: LayoutDashboard, to: "/admin" },
  { label: "Agencies", icon: Building2, to: "/admin/agencies" },
  { label: "Staff accounts", icon: UserRoundCog, to: "/admin/staff" },
  { label: "Restrictions", icon: Shield, to: "/admin/restrictions" },
  { label: "System analytics", icon: ChartNoAxesCombined, to: "/admin/analytics" },
  { label: "Audit log", icon: FileClock, to: "/admin/audit" },
  { label: "Settings", icon: Settings, to: "/admin/settings" },
];

const titles = {
  "/admin": "Overview",
  "/admin/agencies": "Agencies",
  "/admin/staff": "Staff accounts",
  "/admin/restrictions": "Restrictions",
  "/admin/analytics": "System analytics",
  "/admin/audit": "Audit log",
  "/admin/settings": "Settings",
};

export function SuperAdminConsole() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [lightTheme, setLightTheme] = useState(() => localStorage.getItem("quickreach-admin-theme") === "light");
  const [connection, setConnection] = useState(navigator.onLine);
  const page = titles[location.pathname] ? location.pathname : "/admin";
  const shellTone = lightTheme ? "bg-slate-100 text-slate-900" : "bg-[#0f1419] text-[#e8eaed]";
  const surface = lightTheme ? "border-slate-200 bg-white" : "border-[#2b3440] bg-[#1a212a]";

  useEffect(() => {
    const online = () => setConnection(true);
    const offline = () => setConnection(false);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, []);

  const toggleTheme = () => setLightTheme((value) => {
    localStorage.setItem("quickreach-admin-theme", value ? "dark" : "light");
    return !value;
  });

  return (
    <div className={cn("flex min-h-screen flex-col font-sans md:h-screen md:flex-row md:overflow-hidden", shellTone)}>
      <AppSidebar roleLabel="Super Admin" items={NAV} tone={lightTheme ? "light" : "dark"} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className={cn("flex min-h-12 shrink-0 items-center justify-between gap-3 border-b px-4", surface)}>
          <div className="flex items-center gap-2"><h1 className="text-sm font-bold">Super Admin</h1><span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-[9px] font-bold", connection ? "bg-green-200 text-green-950" : "bg-amber-200 text-amber-950")}><span className={cn("h-1.5 w-1.5 rounded-full", connection ? "bg-green-700" : "bg-amber-700")} />{connection ? "Connected" : "Offline"}</span></div>
          <div className="flex items-center gap-2"><button type="button" onClick={toggleTheme} className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg border px-3 text-xs font-semibold", lightTheme ? "border-slate-300 bg-white" : "border-[#2b3440] bg-[#0f1419]")}>{lightTheme ? <Sun size={14} /> : <Moon size={14} />}Theme</button><span className="max-w-36 truncate border-l border-current/15 pl-3 text-[10px]">{user?.name || "Administrator"}</span></div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="mb-3 flex items-center gap-2 md:hidden"><h2 className="text-lg font-bold">{titles[page]}</h2><ChevronDown size={16} className="opacity-50" /></div>
          {page === "/admin" && <OverviewPage surface={surface} light={lightTheme} navigate={navigate} />}
          {page === "/admin/agencies" && <AgenciesPage surface={surface} light={lightTheme} />}
          {page === "/admin/staff" && <StaffPage surface={surface} light={lightTheme} />}
          {page === "/admin/restrictions" && <RestrictionsPage surface={surface} light={lightTheme} />}
          {page === "/admin/analytics" && <SystemAnalyticsPage surface={surface} light={lightTheme} />}
          {page === "/admin/audit" && <AuditPage surface={surface} light={lightTheme} />}
          {page === "/admin/settings" && <SettingsPage surface={surface} light={lightTheme} />}
        </main>
      </div>
    </div>
  );
}

function OverviewPage({ surface, light, navigate }) {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const [incidentsResult, agenciesResult, restrictionsResult] = await Promise.allSettled([
      apiFetch("/api/incidents"), apiFetch("/api/agencies"), apiFetch("/api/admin/restrictions"),
    ]);
    const incidents = incidentsResult.status === "fulfilled" ? incidentsResult.value.incidents || [] : [];
    const agencies = agenciesResult.status === "fulfilled" ? agenciesResult.value.agencies || [] : [];
    const restrictions = restrictionsResult.status === "fulfilled" ? restrictionsResult.value.restrictions || [] : [];
    setSummary({ incidents, agencies, restrictions });
    setError([incidentsResult, agenciesResult, restrictionsResult].some((result) => result.status === "rejected") ? "Some overview data could not be loaded." : "");
  }, []);
  useEffect(() => { load(); }, [load]);
  const incidents = summary?.incidents || [];
  const active = incidents.filter((item) => !["Resolved", "Cancelled", "False alarm"].includes(item.status));
  const unack = active.filter((item) => !item.acknowledged_at && item.status !== "Acknowledged");
  const byAgency = (summary?.agencies || []).map((agency) => ({ agency, count: active.filter((incident) => String(incident.agency_id || "") === String(agency._id)).length }));
  return <>
    <PageTitle title="System overview" light={light} />{error && <ErrorNotice>{error}</ErrorNotice>}
    <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <MetricCard title="Open incidents" value={active.length} icon={Activity} surface={surface} light={light} />
      <MetricCard title="Unacknowledged" value={unack.length} icon={AlertTriangle} surface={surface} light={light} alert={unack.length > 0} />
      <MetricCard title="Queue acknowledged" value={active.length ? `${Math.round(((active.length - unack.length) / active.length) * 100)}%` : "—"} icon={Activity} surface={surface} light={light} />
      <MetricCard title="Active restrictions" value={(summary?.restrictions || []).length} icon={Shield} surface={surface} light={light} />
    </div>
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <Panel title="Open incidents by agency" surface={surface} light={light} action={<button onClick={() => navigate("/admin/analytics")} className="text-[10px] font-semibold text-blue-400">System analytics →</button>}>
        {byAgency.length ? byAgency.map(({ agency, count }) => <div key={agency._id} className="flex justify-between border-b border-current/10 py-2 text-xs"><span>{agency.name}</span><strong>{count} open</strong></div>) : <Empty text="No agency incident data yet." light={light} />}
      </Panel>
      <Panel title="Agency status" surface={surface} light={light} action={<button onClick={() => navigate("/admin/agencies")} className="text-[10px] font-semibold text-blue-400">Manage agencies →</button>}>
        {(summary?.agencies || []).length ? summary.agencies.slice(0, 6).map((agency) => <div key={agency._id} className="flex items-center justify-between border-b border-current/10 py-2 text-xs"><span>{agency.name}</span><StatusBadge status={agency.status} light={light} /></div>) : <Empty text="No agencies registered." light={light} />}
      </Panel>
    </div>
  </>;
}

function AgenciesPage({ surface, light }) {
  const [agencies, setAgencies] = useState([]);
  const [facilityCounts, setFacilityCounts] = useState({});
  const [selected, setSelected] = useState(null);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [showRegister, setShowRegister] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const payload = await apiFetch("/api/agencies");
      const rows = payload.agencies || [];
      setAgencies(rows);
      const counts = await Promise.all(rows.map(async (agency) => {
        try { const result = await apiFetch(`/api/agencies/${agency._id}/facilities`); return [agency._id, (result.facilities || []).length]; }
        catch { return [agency._id, 0]; }
      }));
      setFacilityCounts(Object.fromEntries(counts));
      setSelected((current) => rows.find((row) => row._id === current?._id) || current || rows[0] || null);
      setError("");
    } catch (loadError) { setError(loadError.message || "Could not load agencies."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const filtered = agencies.filter((agency) => agency.name.toLowerCase().includes(query.toLowerCase()) && (!type || agency.type === type) && (!status || agency.status === status));
  const saveAgency = async (form) => {
    try { await apiFetch("/api/agencies", { method: "POST", body: form }); setShowRegister(false); await load(); }
    catch (saveError) { setError(saveError.message || "Could not register agency."); }
  };
  const changeStatus = async (reason = "", requestedStatus) => {
    if (!selected) return;
    const next = requestedStatus || (selected.status === "suspended" ? "active" : "suspended");
    try { const payload = await apiFetch(`/api/agencies/${selected._id}`, { method: "PATCH", body: { status: next, ...(next === "suspended" ? { reason } : {}) } }); setSelected(payload.agency); await load(); }
    catch (saveError) { setError(saveError.message || "Could not update agency."); }
  };
  return <>
    <div className="mb-3 flex items-center justify-between gap-3"><PageTitle title="Agencies" light={light} /><button type="button" onClick={() => setShowRegister(true)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"><Plus size={14} />Register agency</button></div>
    {error && <ErrorNotice>{error}</ErrorNotice>}
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]">
      <Panel surface={surface} light={light}>
        <div className="mb-3 grid gap-2 sm:grid-cols-[minmax(150px,1fr)_auto_auto]"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search agencies…" className={inputClass(light)} /><select value={type} onChange={(event) => setType(event.target.value)} className={inputClass(light)}><option value="">All types</option><option value="health">Health</option><option value="fire">Fire</option><option value="police">Police</option><option value="other">Other</option></select><select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass(light)}><option value="">All statuses</option><option value="active">Active</option><option value="pending_verification">Pending verification</option><option value="suspended">Suspended</option></select></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-xs"><thead className="text-[10px] opacity-70"><tr>{["Name", "Type", "Coverage", "Facilities", "Status"].map((name) => <th key={name} className="px-2 py-2 font-medium">{name}</th>)}</tr></thead><tbody>{filtered.map((agency) => <tr key={agency._id} onClick={() => { setSelected(agency); setShowRegister(false); }} className={cn("cursor-pointer border-t border-current/10 hover:bg-blue-900/10", selected?._id === agency._id && (light ? "bg-blue-50" : "bg-[#202b38]"))}><td className="px-2 py-3 font-semibold">{agency.name}</td><td className="px-2 py-3 capitalize opacity-70">{agency.type}</td><td className="px-2 py-3 opacity-70">{agency.coverage?.sub_cities?.length || 0} sub-cities</td><td className="px-2 py-3">{facilityCounts[agency._id] ?? "—"}</td><td className="px-2 py-3"><StatusBadge status={agency.status} light={light} /></td></tr>)}</tbody></table>{!filtered.length && <Empty text="No agencies match these filters." light={light} />}</div>
      </Panel>
      <Panel surface={surface} light={light}>
        {showRegister ? <AgencyRegister onCancel={() => setShowRegister(false)} onSave={saveAgency} light={light} /> : selected ? <AgencyDetails agency={selected} facilityCount={facilityCounts[selected._id] || 0} onStatusChange={changeStatus} light={light} /> : <Empty text="Select an agency to see details." light={light} />}
      </Panel>
    </div>
  </>;
}

function AgencyRegister({ onCancel, onSave, light }) {
  const [form, setForm] = useState({ name: "", type: "health", contact_phone: "", contact_email: "", coverage: { sub_cities: [] } });
  const [busy, setBusy] = useState(false);
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  return <form onSubmit={async (event) => { event.preventDefault(); setBusy(true); await onSave(form); setBusy(false); }} className="space-y-3"><div className="flex items-center justify-between"><h2 className="font-bold">Register agency</h2><button type="button" onClick={onCancel} aria-label="Close" className="rounded p-1 hover:bg-slate-700/20"><X size={16} /></button></div><Field label="Agency name"><input required value={form.name} onChange={(event) => update("name", event.target.value)} className={inputClass(light)} placeholder="Agency name" /></Field><Field label="Agency type"><select value={form.type} onChange={(event) => update("type", event.target.value)} className={inputClass(light)}><option value="health">Medical emergency response</option><option value="fire">Fire & rescue</option><option value="police">Police</option><option value="other">Other</option></select></Field><Field label="Dispatch phone"><input value={form.contact_phone} onChange={(event) => update("contact_phone", event.target.value)} className={inputClass(light)} /></Field><Field label="Contact email"><input type="email" value={form.contact_email} onChange={(event) => update("contact_email", event.target.value)} className={inputClass(light)} /></Field><Field label="Coverage sub-cities"><input value={form.coverage.sub_cities.join(", ")} onChange={(event) => setForm((current) => ({ ...current, coverage: { sub_cities: event.target.value.split(",").map((item) => item.trim()).filter(Boolean) } }))} className={inputClass(light)} placeholder="Bole, Kirkos, Yeka" /></Field><button disabled={busy} className="min-h-10 w-full rounded-lg bg-blue-700 px-3 text-xs font-bold text-white disabled:opacity-50">{busy ? "Registering…" : "Register agency"}</button></form>;
}

function AgencyDetails({ agency, facilityCount, onStatusChange, light }) {
  const [tab, setTab] = useState("Details");
  const [reason, setReason] = useState("");
  return <div><div className="mb-3 flex items-start justify-between gap-2"><div><h2 className="text-base font-bold">{agency.name}</h2><StatusBadge status={agency.status} light={light} /></div><button type="button" onClick={() => { if (agency.status === "suspended") onStatusChange("", "active"); else if (reason.trim()) onStatusChange(reason, "suspended"); else setReason(" "); }} className={cn("min-h-9 rounded-lg px-3 text-[10px] font-bold text-white", agency.status === "suspended" ? "bg-green-700" : "bg-red-700")}>{agency.status === "suspended" ? "Activate" : "Suspend"}</button></div>
    {agency.status !== "suspended" && reason === " " && <div className="mb-2"><textarea autoFocus value={reason.trim() ? reason : ""} onChange={(event) => setReason(event.target.value)} placeholder="Reason required to suspend" className={inputClass(light)} /><button type="button" onClick={() => reason.trim() && onStatusChange(reason, "suspended")} className="mt-1 min-h-8 w-full rounded bg-red-700 text-xs text-white">Confirm suspension</button></div>}
    <div className="mb-3 grid grid-cols-4 border-b border-current/10 text-center">{["Details", "Coverage", "Verify", "Facilities"].map((item) => <button key={item} onClick={() => setTab(item)} className={cn("border-b-2 py-2 text-[9px]", tab === item ? "border-blue-600 text-blue-500" : "border-transparent opacity-70")}>{item}</button>)}</div>
    {tab === "Details" && <div className="space-y-3 text-xs"><Detail label="Agency type" value={agency.type} /><Detail label="Dispatch phone" value={agency.contact_phone || "Not provided"} /><Detail label="Contact email" value={agency.contact_email || "Not provided"} /><Detail label="Call taker" value={agency.is_call_taker ? "Yes" : "No"} /></div>}
    {tab === "Coverage" && <div><p className="mb-2 text-[10px] opacity-70">Coverage sub-cities</p><div className="flex flex-wrap gap-1">{(agency.coverage?.sub_cities || []).length ? agency.coverage.sub_cities.map((city) => <span key={city} className="rounded-full border border-current/15 px-2 py-1 text-[10px]">{city}</span>) : <span className="text-xs opacity-60">No coverage areas listed.</span>}</div></div>}
    {tab === "Verify" && <div className="space-y-3 text-xs"><Detail label="Verification reference" value={agency.verification_ref || "No reference provided"} /><p className="opacity-70">Agency status: {agency.status.replaceAll("_", " ")}</p>{agency.status === "pending_verification" && <button type="button" onClick={() => onStatusChange("Verification checked by super admin.", "active")} className="min-h-9 w-full rounded-lg bg-blue-700 text-xs font-bold text-white">Verify and activate</button>}</div>}
    {tab === "Facilities" && <div className="space-y-2 text-xs"><p>{facilityCount} facilities on record.</p><a href="/hospitals" className="font-semibold text-blue-500">Open facilities management →</a></div>}
  </div>;
}

function StaffPage({ surface, light }) {
  const [dispatchers, setDispatchers] = useState([]);
  const [agencies, setAgencies] = useState([]);
  const [form, setForm] = useState({ name: "", email: "", agency_id: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const [people, organizations] = await Promise.all([apiFetch("/api/auth/dispatchers"), apiFetch("/api/agencies")]); setDispatchers(people.dispatchers || []); setAgencies(organizations.agencies || []); setForm((current) => ({ ...current, agency_id: current.agency_id || organizations.agencies?.[0]?._id || "" })); }
    catch (loadError) { setError(loadError.message || "Could not load staff accounts."); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const agencyName = (id) => agencies.find((agency) => String(agency._id) === String(id))?.name || "—";
  const invite = async (event) => { event.preventDefault(); setError(""); setNotice(""); setBusy(true); try { await apiFetch("/api/admin/dispatchers", { method: "POST", body: form }); setNotice("Invitation sent to the staff member’s email address."); setForm((current) => ({ ...current, name: "", email: "" })); await load(); } catch (inviteError) { await load(); setError(inviteError.message || "Invitation could not be sent."); } finally { setBusy(false); } };
  const action = async (dispatcher, actionName) => { setError(""); setNotice(""); try { if (actionName === "resend") { await apiFetch(`/api/admin/dispatchers/${dispatcher._id}/resend-invite`, { method: "POST" }); setNotice(`Invitation resent to ${dispatcher.email}.`); } else { const reason = window.prompt("Enter an audit reason for this account change:"); if (!reason?.trim()) return; await apiFetch(`/api/admin/dispatchers/${dispatcher._id}/status`, { method: "PATCH", body: { active: dispatcher.status === "suspended", reason } }); } await load(); } catch (actionError) { setError(actionError.message || "Could not update staff account."); } };
  return <><PageTitle title="Staff accounts" light={light} action={<span className="text-xs opacity-70">{dispatchers.length} dispatcher accounts</span>} />{error && <ErrorNotice>{error}</ErrorNotice>}{notice && <SuccessNotice>{notice}</SuccessNotice>}
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]"><Panel surface={surface} light={light}><div className="overflow-x-auto"><table className="w-full min-w-[600px] text-left text-xs"><thead><tr>{["Name", "Role", "Agency", "Status", "Actions"].map((item) => <th key={item} className="px-2 py-2 text-[10px] font-medium opacity-70">{item}</th>)}</tr></thead><tbody>{dispatchers.map((person) => <tr key={person._id} className="border-t border-current/10"><td className="px-2 py-3"><b className="block">{person.name}</b><span className="text-[10px] opacity-60">{person.email}</span></td><td className="px-2 py-3">Dispatcher</td><td className="px-2 py-3">{agencyName(person.agency_id)}</td><td className="px-2 py-3"><StatusBadge status={person.status} light={light} /></td><td className="px-2 py-3">{person.status === "suspended" ? <button type="button" onClick={() => action(person, "activate")} className="cursor-pointer rounded-lg border border-current/15 px-3 py-2 text-[10px] font-semibold hover:bg-current/10">Activate</button> : person.email_verified ? <button type="button" onClick={() => action(person, "deactivate")} className="cursor-pointer rounded-lg bg-red-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-red-600">Deactivate</button> : <button type="button" onClick={() => action(person, "resend")} aria-label={`Resend invitation to ${person.email}`} className="cursor-pointer rounded-lg border border-current/15 px-3 py-2 text-[10px] font-semibold hover:bg-current/10">Resend invite</button>}</td></tr>)}</tbody></table>{!dispatchers.length && <Empty text="No staff accounts yet." light={light} />}</div></Panel>
      <Panel surface={surface} light={light}><form onSubmit={invite} className="space-y-3"><h2 className="font-bold">Invite staff member</h2><Field label="Full name"><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Meron Kebede" className={inputClass(light)} /></Field><Field label="Work email"><input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} placeholder="name@agency.gov.et" className={inputClass(light)} /></Field><Field label="Role"><select disabled className={inputClass(light)}><option>Dispatcher</option></select></Field><Field label="Agency"><select required value={form.agency_id} onChange={(event) => setForm({ ...form, agency_id: event.target.value })} className={inputClass(light)}>{agencies.map((agency) => <option key={agency._id} value={agency._id}>{agency.name}</option>)}</select></Field><button disabled={busy || !agencies.length} className="min-h-10 w-full rounded-lg bg-blue-700 text-xs font-bold text-white disabled:opacity-50">{busy ? "Sending…" : "Send invitation"}</button></form></Panel>
    </div>
  </>;
}

function RestrictionsPage({ surface, light }) {
  const [data, setData] = useState({ restrictions: [], abuse_identities: [] });
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { const [restrictions, reviews] = await Promise.all([apiFetch("/api/admin/restrictions"), apiFetch("/api/admin/review")]); const merged = [...(restrictions.restrictions || []).map((item) => ({ ...item, record_type: "user" })), ...(reviews.review || []).map((item) => ({ ...item, record_type: "identity" }))]; setData({ restrictions: merged }); setSelected((current) => merged.find((item) => item._id === current?._id) || merged[0] || null); } catch (loadError) { setError(loadError.message || "Could not load restrictions."); } }, []);
  useEffect(() => { load(); }, [load]);
  const lift = async () => { if (!selected) return; if (!reason.trim()) { setError("Add a reason before lifting this restriction."); return; } try { if (selected.record_type === "identity") await apiFetch(`/api/admin/review/${selected._id}`, { method: "PATCH", body: { action: "lift_restrictions", reason } }); else await apiFetch(`/api/admin/restrictions/${selected._id}`, { method: "PATCH", body: { lift: true, reason } }); setReason(""); await load(); } catch (actionError) { setError(actionError.message || "Could not lift restriction."); } };
  return <><PageTitle title="Restrictions review" light={light} subtitle="Reporter descriptions stay private; review uses restriction metadata and strike counts only." />{error && <ErrorNotice>{error}</ErrorNotice>}<div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_290px]"><Panel surface={surface} light={light}><div className="overflow-x-auto"><table className="w-full min-w-[540px] text-left text-xs"><thead><tr>{["Account", "Level", "Reason", "Strikes", "Expires"].map((item) => <th key={item} className="px-2 py-2 text-[10px] font-medium opacity-70">{item}</th>)}</tr></thead><tbody>{data.restrictions.map((item) => <tr key={item._id} onClick={() => setSelected(item)} className={cn("cursor-pointer border-t border-current/10", selected?._id === item._id && (light ? "bg-blue-50" : "bg-[#202b38]"))}><td className="px-2 py-3 font-mono">{item.name || `USR-${String(item.phone_last4 || item._id).slice(-4)}`}</td><td className="px-2 py-3"><StatusBadge status={item.restriction?.level || "Review"} light={light} /></td><td className="px-2 py-3">{item.restriction?.reason || item.review_reason || (item.needs_review ? "Needs review" : "Active restriction")}</td><td className="px-2 py-3">{item.strikes?.length || 0}</td><td className="px-2 py-3 font-mono">{item.restriction?.until ? new Date(item.restriction.until).toLocaleString() : "Review"}</td></tr>)}</tbody></table>{!data.restrictions.length && <Empty text="No active restrictions or reviews." light={light} />}</div></Panel>
      <Panel surface={surface} light={light}>{selected ? <div className="space-y-3"><div className="flex justify-between"><h2 className="font-mono font-bold">{selected.name || `USR-${String(selected.phone_last4 || selected._id).slice(-4)}`}</h2>{selected.needs_review && <StatusBadge status="Appeal open" light={light} />}</div><div className={cn("rounded-lg border p-3 text-xs", surface)}><p className="mb-1 font-semibold">Strike history (counts only)</p><p>{selected.strikes?.length || 0} recorded strikes</p><p className="mt-1 opacity-70">{selected.review_reason || selected.restriction?.reason || "No review note available."}</p></div><Field label="Reason to lift restriction"><textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Required audit reason…" className={inputClass(light)} /></Field><button onClick={lift} className="min-h-10 w-full rounded-lg bg-blue-700 text-xs font-bold text-white">Lift restriction</button></div> : <Empty text="Select a restriction to review." light={light} />}</Panel></div></>;
}

function SystemAnalyticsPage({ surface, light }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { apiFetch("/api/analytics/overview").then(setData).catch((loadError) => setError(loadError.message || "Could not load analytics.")); }, []);
  const metrics = data?.metrics || {};
  const max = Math.max(1, ...(data?.incident_trends || []).map((item) => item.incidents));
  const exportCsv = () => { const rows = [["date", "incidents"], ...(data?.incident_trends || []).map((item) => [item.day, item.incidents])]; downloadCsv("quickreach-system-analytics.csv", rows); };
  return <><PageTitle title="System analytics" light={light} action={<button onClick={exportCsv} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white"><Download size={14} />Export CSV</button>} />{error && <ErrorNotice>{error}</ErrorNotice>}<div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4"><MetricCard title="Incidents in period" value={metrics.total_incidents ?? "—"} icon={Activity} surface={surface} light={light} /><MetricCard title="Average acknowledgement" value={`${metrics.avg_response_min ?? "—"} min`} icon={Activity} surface={surface} light={light} /><MetricCard title="False alarm rate" value={`${metrics.false_alarm_rate_pct ?? "—"}%`} icon={AlertTriangle} surface={surface} light={light} /><MetricCard title="Average arrival" value={`${metrics.avg_arrival_min ?? "—"} min`} icon={Users} surface={surface} light={light} /></div><div className="mt-3 grid gap-3 xl:grid-cols-2"><Panel title="Incidents by day" surface={surface} light={light}>{(data?.incident_trends || []).length ? <div className="flex h-44 items-end gap-1 overflow-x-auto border-b border-current/15 pb-1">{data.incident_trends.map((point) => <div key={point.day} title={`${point.day}: ${point.incidents}`} className="min-w-2 flex-1 rounded-t bg-blue-700" style={{ height: `${Math.max(5, (point.incidents / max) * 100)}%` }} />)}</div> : <Empty text="No incident trend data yet." light={light} />}</Panel><Panel title="Incidents by agency" surface={surface} light={light}>{(data?.agency_breakdown || []).length ? data.agency_breakdown.map((item) => <div key={item.agency_id} className="flex justify-between border-b border-current/10 py-2 text-xs"><span>{item.agency_name} <span className="opacity-60">({item.agency_type})</span></span><strong>{item.incidents}</strong></div>) : <Empty text="No agency breakdown available." light={light} />}</Panel><Panel title="Anonymised hotspots" surface={surface} light={light}>{(data?.incident_hotspots || []).length ? data.incident_hotspots.map((item) => <div key={item.zone} className="flex justify-between border-b border-current/10 py-2 text-xs"><span className="font-mono">{item.zone}</span><b>{item.count} reports</b></div>) : <Empty text="No location data available." light={light} />}</Panel><Panel title="Facility capacity freshness" surface={surface} light={light}>{(data?.hospital_load || []).length ? data.hospital_load.map((facility) => <div key={facility.facility_id} className="flex items-center justify-between border-b border-current/10 py-2 text-xs"><span>{facility.name}</span><span className={facility.capacity_stale ? "text-amber-500" : "text-green-500"}>{facility.capacity_stale ? "Stale" : "Current"} · {facility.available_beds}/{facility.capacity} beds</span></div>) : <Empty text="No facilities available." light={light} />}</Panel></div></>;
}

function AuditPage({ surface, light }) {
  const [entries, setEntries] = useState([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { const payload = await apiFetch("/api/admin/audit?limit=200"); setEntries(payload.entries || []); setError(""); } catch (loadError) { setError(loadError.message || "Could not load audit log."); } }, []);
  useEffect(() => { load(); }, [load]);
  const filtered = entries.filter((entry) => `${entry.actor?.name || ""} ${entry.actor?.email || ""} ${entry.action} ${entry.target_type} ${entry.target_id}`.toLowerCase().includes(query.toLowerCase()));
  const csv = () => downloadCsv("quickreach-audit-log.csv", [["time", "actor", "action", "target", "before", "after"], ...filtered.map((entry) => [entry.at, entry.actor?.name || entry.actor?.email || "System", entry.action, `${entry.target_type}:${entry.target_id || ""}`, JSON.stringify(entry.before ?? ""), JSON.stringify(entry.after ?? "")])]);
  return <><PageTitle title="Audit log" light={light} action={<button onClick={csv} className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white"><Download size={14} />Export CSV</button>} />{error && <ErrorNotice>{error}</ErrorNotice>}<Panel surface={surface} light={light}><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by actor or target…" className={cn(inputClass(light), "mb-3 max-w-sm")} /><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead><tr>{["Time", "Actor", "Action", "Target", "Before → After"].map((item) => <th key={item} className="px-2 py-2 text-[10px] font-medium opacity-70">{item}</th>)}</tr></thead><tbody>{filtered.map((entry) => <tr key={`${entry._id || entry.at}-${entry.action}`} className="border-t border-current/10"><td className="px-2 py-2 font-mono">{new Date(entry.at).toLocaleString()}</td><td className="px-2 py-2">{entry.actor?.name || entry.actor?.email || "System"}</td><td className="px-2 py-2 font-mono">{entry.action}</td><td className="px-2 py-2">{entry.target_type} · {entry.target_id}</td><td className="max-w-72 truncate px-2 py-2 font-mono text-[10px]">{JSON.stringify(entry.before ?? "—")} → {JSON.stringify(entry.after ?? "—")}</td></tr>)}</tbody></table>{!filtered.length && <Empty text="No audit events match." light={light} />}</div></Panel></>;
}

function SettingsPage({ surface, light }) {
  const [settings, setSettings] = useState(null);
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { apiFetch("/api/admin/settings").then((payload) => { setSettings(payload.settings); setSaved(payload.settings); }).catch((loadError) => setError(loadError.message || "Could not load settings.")); }, []);
  const changed = JSON.stringify(settings) !== JSON.stringify(saved);
  const update = (section, key, value) => setSettings((current) => ({ ...current, [section]: { ...current[section], [key]: value } }));
  const save = async () => { setSaving(true); setError(""); try { const payload = await apiFetch("/api/admin/settings", { method: "PATCH", body: { settings } }); setSettings(payload.settings); setSaved(payload.settings); } catch (saveError) { setError(saveError.message || "Could not save settings."); } finally { setSaving(false); } };
  const sections = [
    ["Escalation timers", "timers", [["Acknowledgement escalation ladder (seconds)", "acknowledgementSeconds", "text"], ["Volunteer accept window (seconds)", "volunteerOfferSeconds", "number"]]],
    ["Dispatch radii", "radii", [["Volunteer radius options (km)", "volunteerKm", "text"]]],
    ["Abuse limits", "abuse", [["Review after strikes", "reviewAfterStrikes", "number"], ["Review window (days)", "reviewWindowDays", "number"], ["Form limit threshold", "limitAt", "number"]]],
  ];
  if (!settings) return <><PageTitle title="Settings" light={light} />{error ? <ErrorNotice>{error}</ErrorNotice> : <Panel surface={surface} light={light}><p className="text-sm opacity-70">Loading system settings…</p></Panel>}</>;
  return <><PageTitle title="Escalation timers & official numbers" light={light} subtitle="Every saved change is written to the audit log." />{error && <ErrorNotice>{error}</ErrorNotice>}<div className="grid gap-3 lg:grid-cols-[190px_minmax(0,1fr)]"><nav className="flex gap-1 overflow-x-auto lg:grid">{[...sections.map(([name]) => name), "Official numbers"].map((name, index) => <a key={name} href={`#settings-section-${index}`} className={cn("rounded-lg px-3 py-2 text-xs", surface)}>{name}</a>)}</nav><div className="space-y-3">{sections.map(([title, section, fields], sectionIndex) => <Panel key={section} title={title} surface={surface} light={light} id={`settings-section-${sectionIndex}`}>{fields.map(([label, key, type]) => <div key={key} className="flex flex-wrap items-center justify-between gap-3 border-t border-current/10 py-3"><div><p className="text-xs font-semibold">{label}</p><p className="text-[10px] opacity-60">Current default: {String(settings[section]?.[key] ?? "—")}</p></div><div className="flex gap-2"><input type={type} value={Array.isArray(settings[section]?.[key]) ? settings[section][key].join(", ") : settings[section]?.[key] ?? ""} onChange={(event) => update(section, key, Array.isArray(settings[section]?.[key]) ? event.target.value.split(",").map(Number).filter(Number.isFinite) : type === "number" ? Number(event.target.value) : event.target.value)} className={cn(inputClass(light), "w-32")} /><button type="button" onClick={() => update(section, key, saved?.[section]?.[key])} className={cn("min-h-9 rounded-lg border px-3 text-[10px]", light ? "border-slate-300" : "border-[#2b3440]")}>Reset</button></div></div>)}</Panel>)}<Panel id="settings-section-3" title="Official numbers" surface={surface} light={light}><div className="grid gap-3 sm:grid-cols-2">{Object.entries(settings.official_numbers || {}).map(([key, value]) => <Field key={key} label={key}><input value={value || ""} onChange={(event) => setSettings((current) => ({ ...current, official_numbers: { ...current.official_numbers, [key]: event.target.value } }))} className={inputClass(light)} /></Field>)}<Field label="SMS fallback number"><input value={settings.sms_fallback_number || ""} onChange={(event) => setSettings((current) => ({ ...current, sms_fallback_number: event.target.value }))} className={inputClass(light)} /></Field></div></Panel></div></div><div className={cn("sticky bottom-0 mt-3 flex items-center justify-between rounded-xl border p-3", surface)}><span className="text-xs">{changed ? "Unsaved changes" : "All changes saved"}</span><div className="flex gap-2"><button type="button" disabled={!changed} onClick={() => setSettings(saved)} className={cn("min-h-9 rounded-lg border px-3 text-xs disabled:opacity-40", light ? "border-slate-300" : "border-[#2b3440]")}>Discard</button><button type="button" disabled={!changed || saving} onClick={save} className="min-h-9 rounded-lg bg-blue-700 px-4 text-xs font-bold text-white disabled:opacity-40">{saving ? "Saving…" : "Save & log change"}</button></div></div></>;
}

function PageTitle({ title, subtitle, action, light }) { return <div className="mb-3 flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">{title}</h2>{subtitle && <p className={cn("mt-0.5 text-[10px]", light ? "text-slate-600" : "text-[#a0a7b1]")}>{subtitle}</p>}</div>{action}</div>; }
function Panel({ title, children, surface, light, action, id }) { return <section id={id} className={cn("min-w-0 rounded-xl border p-3", surface)}>{(title || action) && <div className="mb-2 flex items-center justify-between gap-2">{title && <h3 className={cn("text-sm font-semibold", light ? "text-slate-800" : "text-[#d7dce2]")}>{title}</h3>}{action}</div>}{children}</section>; }
function MetricCard({ title, value, icon: Icon, surface, alert = false }) { return <section className={cn("rounded-xl border p-3", surface, alert && "border-red-700")}><div className="flex items-center justify-between"><span className="text-[10px] opacity-70">{title}</span><Icon size={15} className={alert ? "text-red-500" : "text-blue-500"} /></div><p className="mt-1 text-2xl font-bold">{value}</p></section>; }
function StatusBadge({ status }) { const active = ["active", "approved", "current"].includes(String(status).toLowerCase()); const muted = ["suspended", "rejected"].includes(String(status).toLowerCase()); return <span className={cn("inline-flex rounded-full px-2 py-1 text-[9px] font-semibold capitalize", active ? "bg-green-200 text-green-950" : muted ? "bg-slate-300 text-slate-900" : "bg-orange-100 text-orange-950")}>{String(status || "unknown").replaceAll("_", " ")}</span>; }
function Field({ label, children }) { return <label className="grid gap-1 text-[10px] font-semibold">{label}{children}</label>; }
function Detail({ label, value }) { return <div><p className="text-[10px] opacity-60">{label}</p><p className="mt-0.5 break-words">{value}</p></div>; }
function Empty({ text, light }) { return <p className={cn("py-5 text-center text-xs", light ? "text-slate-500" : "text-slate-400")}>{text}</p>; }
function ErrorNotice({ children }) { return <p role="alert" className="mb-3 rounded-lg border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-200">{children}</p>; }
function SuccessNotice({ children }) { return <p role="status" className="mb-3 rounded-lg border border-green-500/40 bg-green-950/30 px-3 py-2 text-xs text-green-200">{children}</p>; }
function inputClass(light) { return cn("min-h-9 w-full rounded-lg border px-3 text-xs outline-none focus:border-blue-500", light ? "border-slate-300 bg-white text-slate-900 placeholder:text-slate-500" : "border-[#2b3440] bg-[#0f1419] text-[#e8eaed] placeholder:text-[#a0a7b1]"); }
function downloadCsv(filename, rows) { const text = rows.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\n"); const blob = new Blob([text], { type: "text/csv;charset=utf-8" }); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); }
