import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, BarChart3, Building2, CheckCircle2, Clock3, Layers } from "lucide-react";
import { apiFetch } from "../lib/api";
import { useAuth } from "../components/AuthProvider";
import { AppAlert } from "../design/ui";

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
    <div className="min-w-0 flex-1">
      <div>
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-accent">
              {isSuperAdmin ? "System view" : user?.agency_name || "Agency operations"}
            </p>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground sm:text-3xl">
              <BarChart3 className="h-7 w-7 text-accent" />
              {isSuperAdmin ? "System analytics" : "Agency analytics"}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Understand incident demand, response speed, facility capacity, and local hotspots for the selected period.
            </p>
          </div>
          <span className="inline-flex min-h-8 items-center gap-2 rounded-full border border-success/20 bg-success/10 px-3 text-xs font-semibold text-success">
            <span className="h-2 w-2 rounded-full bg-success" />Live data · refreshes every 30 sec
          </span>
        </header>

        <form
          className="mb-6 grid gap-3 rounded-2xl border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5"
          onSubmit={(event) => { event.preventDefault(); setAppliedFilters(filters); }}
        >
          {isSuperAdmin && (
            <label className="text-xs font-bold text-muted">Agency
              <select value={filters.agency_id} onChange={(event) => setFilters({ ...filters, agency_id: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-page px-3 text-sm text-foreground">
                <option value="">All agencies</option>
                {agencies.map((agency) => <option key={agency._id} value={agency._id}>{agency.name}</option>)}
              </select>
            </label>
          )}
          <label className="text-xs font-bold text-muted">From
            <input type="date" value={filters.from} onChange={(event) => setFilters({ ...filters, from: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-page px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-bold text-muted">To
            <input type="date" value={filters.to} onChange={(event) => setFilters({ ...filters, to: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-page px-3 text-sm text-foreground" />
          </label>
          <label className="text-xs font-bold text-muted">Incident type
            <select value={filters.type} onChange={(event) => setFilters({ ...filters, type: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-page px-3 text-sm text-foreground">
              <option value="">All types</option>
              {INCIDENT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </label>
          <button className="min-h-11 self-end rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white hover:opacity-90">Apply filters</button>
        </form>

        {error && (
          <AppAlert
            variant="error"
            title="Analytics unavailable"
            message={error}
            onRetry={() => void load()}
            onDismiss={() => setError("")}
            className="mb-4"
          />
        )}
        {staleFacilities.length > 0 && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Bed availability needs confirmation at {staleFacilities.map((f) => f.name).join(", ")}.</span>
          </div>
        )}

        <section aria-label="Incident metrics" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Metric icon={<Activity />} label="Incidents" value={metrics.total_incidents ?? 0} />
          <Metric icon={<CheckCircle2 />} label="Dispatch success" value={`${metrics.dispatch_success_pct ?? 0}%`} />
          <Metric icon={<Clock3 />} label="Time to acknowledge" value={`${metrics.avg_response_min ?? 0} min`} />
          <Metric icon={<Clock3 />} label="Time to arrive" value={`${metrics.avg_arrival_min ?? 0} min`} />
          <Metric icon={<Layers />} label="Average priority" value={metrics.average_priority ?? 0} />
        </section>

        {loading && !data ? (
          <p role="status" className="py-10 text-center text-muted">Loading analytics…</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Incident volume by day">
              {(data?.incident_trends || []).length ? (
                <div className="space-y-3">
                  {data.incident_trends.map((row) => (
                    <div key={row.day} className="grid grid-cols-[5rem_1fr_2rem] items-center gap-3 text-xs sm:grid-cols-[7rem_1fr_2rem] sm:text-sm">
                      <span className="text-muted">{row.day}</span>
                      <div className="h-2.5 rounded-full bg-border">
                        <div className="h-2.5 rounded-full bg-accent" style={{ width: `${Math.max(3, Math.min(100, (Number(row.incidents || 0) / maxDailyIncidents) * 100))}%` }} />
                      </div>
                      <strong className="text-right text-foreground">{row.incidents}</strong>
                    </div>
                  ))}
                </div>
              ) : <Empty />}
            </Panel>
            <Panel title="Incident types">
              {(data?.emergency_distribution || []).length ? data.emergency_distribution.map((row) => (
                <div key={row.name} className="flex justify-between border-b border-border py-2 text-sm">
                  <span className="text-foreground">{row.name}</span>
                  <strong className="text-foreground">{row.value}</strong>
                </div>
              )) : <Empty />}
            </Panel>
            <Panel title="Facility capacity">
              {(data?.hospital_load || []).length ? data.hospital_load.map((facility) => (
                <div key={facility.facility_id || facility.name} className="mb-4">
                  <div className="flex justify-between gap-3 text-sm">
                    <span className="text-foreground">{facility.name}</span>
                    <span className="text-muted">{facility.available_beds} / {facility.capacity} beds</span>
                  </div>
                  <div className="mt-2 h-2 rounded bg-border">
                    <div className={`h-2 rounded ${facility.capacity_stale ? "bg-warning" : "bg-success"}`} style={{ width: `${Math.max(0, Math.min(100, facility.load_pct))}%` }} />
                  </div>
                  {facility.capacity_stale && <p className="mt-1 text-xs text-warning">Stale or not confirmed</p>}
                </div>
              )) : <Empty />}
            </Panel>
            <Panel title="Incident hotspots">
              {(data?.incident_hotspots || []).length ? data.incident_hotspots.map((zone) => (
                <div key={zone.zone} className="flex justify-between border-b border-border py-2 text-sm">
                  <span className="text-foreground">{zone.zone}</span>
                  <strong className="text-foreground">{zone.count}</strong>
                </div>
              )) : <Empty />}
            </Panel>
            {isSuperAdmin && (
              <Panel title="Incidents by agency">
                {(data?.agency_breakdown || []).length ? data.agency_breakdown.map((agency) => (
                  <div key={agency.agency_id} className="flex justify-between border-b border-border py-2 text-sm">
                    <span className="text-foreground">{agency.agency_name} <span className="text-muted">({agency.agency_type})</span></span>
                    <strong className="text-foreground">{agency.incidents}</strong>
                  </div>
                )) : <Empty />}
              </Panel>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ icon, label, value }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
      <div className="mb-2 text-accent">{React.cloneElement(icon, { size: 18 })}</div>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-bold text-foreground sm:text-2xl">{value}</p>
    </div>
  );
}

function Panel({ title, children }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-5">
      <h2 className="mb-4 text-base font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Empty() {
  return <p className="py-4 text-sm text-muted">No data for this selection.</p>;
}
