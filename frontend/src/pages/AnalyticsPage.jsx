import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, BarChart3, Building2, CheckCircle2, Clock3, Layers } from "lucide-react";
import { apiFetch } from "../lib/api";
import { DispatcherSidebar } from "../components/DispatcherSidebar";
import { useAuth } from "../components/AuthProvider";

const INCIDENT_TYPES = ["Medical", "Fire", "Crime or threat", "Accident", "Disaster", "Unsure"];

export function AnalyticsPage() {
  const { user } = useAuth();
  const isSuperAdmin = ["admin", "super_admin"].includes(String(user?.role || "").toLowerCase());
  const [data, setData] = useState(null);
  const [agencies, setAgencies] = useState([]);
  const [filters, setFilters] = useState({ from: "", to: "", type: "", agency_id: "" });
  const [appliedFilters, setAppliedFilters] = useState(filters);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const queryString = useMemo(() => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(appliedFilters)) {
      if (value) query.set(key, value);
    }
    return query.toString();
  }, [appliedFilters]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const payload = await apiFetch(`/api/analytics/overview${queryString ? `?${queryString}` : ""}`);
      setData(payload);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Could not load analytics.");
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    apiFetch("/api/agencies")
      .then((payload) => setAgencies(payload.agencies || []))
      .catch(() => setAgencies([]));
  }, [isSuperAdmin]);

  const metrics = data?.metrics || {};
  const staleFacilities = (data?.hospital_load || []).filter((facility) => facility.capacity_stale);
  const maxDailyIncidents = Math.max(1, ...(data?.incident_trends || []).map((row) => Number(row.incidents) || 0));

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-white md:flex-row">
      <DispatcherSidebar />
      <main className="min-w-0 flex-1 p-5 sm:p-8">
        <div className="mx-auto max-w-7xl">
          <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-blue-300">{isSuperAdmin ? "System view" : user?.agency_name || "Agency operations"}</p>
              <h1 className="flex items-center gap-2 text-2xl font-bold sm:text-3xl">
                <BarChart3 className="h-7 w-7 text-blue-400" /> {isSuperAdmin ? "System analytics" : "Agency analytics"}
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-400">Understand incident demand, response speed, facility capacity, and local hotspots for the selected period.</p>
            </div>
            <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 text-xs font-semibold text-emerald-200"><span className="h-2 w-2 rounded-full bg-emerald-400" />Live data · refreshes every 30 sec</span>
          </header>

          <form
            className="mb-6 grid gap-3 rounded-2xl border border-white/10 bg-slate-900 p-4 sm:grid-cols-2 lg:grid-cols-5"
            onSubmit={(event) => { event.preventDefault(); setAppliedFilters(filters); }}
          >
            {isSuperAdmin && <label className="text-xs font-bold text-slate-400">Agency
              <select value={filters.agency_id} onChange={(event) => setFilters({ ...filters, agency_id: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg bg-slate-800 px-3 text-sm text-white">
                <option value="">All agencies</option>
                {agencies.map((agency) => <option key={agency._id} value={agency._id}>{agency.name}</option>)}
              </select>
            </label>}
            <label className="text-xs font-bold text-slate-400">From
              <input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg bg-slate-800 px-3 text-sm text-white" />
            </label>
            <label className="text-xs font-bold text-slate-400">To
              <input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg bg-slate-800 px-3 text-sm text-white" />
            </label>
            <label className="text-xs font-bold text-slate-400">Incident type
              <select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg bg-slate-800 px-3 text-sm text-white">
                <option value="">All types</option>
                {INCIDENT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <button className="min-h-11 self-end rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold hover:bg-blue-600">Apply filters</button>
          </form>

          {error && <p role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          {staleFacilities.length > 0 && <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Bed availability needs confirmation at {staleFacilities.map((facility) => facility.name).join(", ")}.</span></div>}

          <section aria-label="Incident metrics" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Metric icon={<Activity />} label="Incidents" value={metrics.total_incidents ?? 0} />
            <Metric icon={<CheckCircle2 />} label="Dispatch success" value={`${metrics.dispatch_success_pct ?? 0}%`} />
            <Metric icon={<Clock3 />} label="Time to acknowledge" value={`${metrics.avg_response_min ?? 0} min`} />
            <Metric icon={<Clock3 />} label="Time to arrive" value={`${metrics.avg_arrival_min ?? 0} min`} />
            <Metric icon={<Layers />} label="Average priority" value={metrics.average_priority ?? 0} />
          </section>

          {loading && !data ? <p role="status" className="py-10 text-center text-slate-400">Loading analytics…</p> : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Incident volume by day">
                {(data?.incident_trends || []).length ? <div className="space-y-3">{data.incident_trends.map((row) => <div key={row.day} className="grid grid-cols-[5rem_1fr_2rem] items-center gap-3 text-xs sm:grid-cols-[7rem_1fr_2rem] sm:text-sm"><span className="text-slate-400">{row.day}</span><div className="h-2.5 rounded-full bg-slate-800"><div className="h-2.5 rounded-full bg-blue-600" style={{ width: `${Math.max(3, Math.min(100, (Number(row.incidents || 0) / maxDailyIncidents) * 100))}%` }} /></div><strong className="text-right">{row.incidents}</strong></div>)}</div> : <Empty />}
              </Panel>
              <Panel title="Incident types">
                {(data?.emergency_distribution || []).length ? data.emergency_distribution.map((row) => <div key={row.name} className="flex justify-between border-b border-white/5 py-2 text-sm"><span>{row.name}</span><strong>{row.value}</strong></div>) : <Empty />}
              </Panel>
              <Panel title="Facility capacity">
                {(data?.hospital_load || []).length ? data.hospital_load.map((facility) => <div key={facility.facility_id || facility.name} className="mb-4"><div className="flex justify-between gap-3 text-sm"><span>{facility.name}</span><span>{facility.available_beds} / {facility.capacity} beds</span></div><div className="mt-2 h-2 rounded bg-slate-800"><div className={`h-2 rounded ${facility.capacity_stale ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${Math.max(0, Math.min(100, facility.load_pct))}%` }} /></div>{facility.capacity_stale && <p className="mt-1 text-xs text-amber-300">Stale or not confirmed</p>}</div>) : <Empty />}
              </Panel>
              <Panel title="Incident hotspots">
                {(data?.incident_hotspots || []).length ? data.incident_hotspots.map((zone) => <div key={zone.zone} className="flex justify-between border-b border-white/5 py-2 text-sm"><span>{zone.zone}</span><strong>{zone.count}</strong></div>) : <Empty />}
              </Panel>
              {isSuperAdmin && <Panel title="Incidents by agency">
                {(data?.agency_breakdown || []).length ? data.agency_breakdown.map((agency) => <div key={agency.agency_id} className="flex justify-between border-b border-white/5 py-2 text-sm"><span>{agency.agency_name} <span className="text-slate-500">({agency.agency_type})</span></span><strong>{agency.incidents}</strong></div>) : <Empty />}
              </Panel>}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function Metric({ icon, label, value }) {
  return <div className="rounded-xl border border-slate-700/80 bg-[#1a212a] p-4 shadow-sm"><div className="mb-2 text-blue-400">{React.cloneElement(icon, { size: 18 })}</div><p className="text-xs text-slate-400">{label}</p><p className="mt-1 text-xl font-bold sm:text-2xl">{value}</p></div>;
}

function Panel({ title, children }) {
  return <section className="rounded-xl border border-slate-700/80 bg-[#1a212a] p-4 shadow-sm sm:p-5"><h2 className="mb-4 text-base font-semibold text-slate-100">{title}</h2>{children}</section>;
}

function Empty() {
  return <p className="py-4 text-sm text-slate-500">No data for this selection.</p>;
}
