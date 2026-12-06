import React, { useMemo, useState } from "react";
import { AlertOctagon, Clock3, MapPin, TriangleAlert } from "lucide-react";
import { cn } from "../../lib/utils";

const severityFor = (incident) => {
  const score = Number(incident.severity_score ?? incident.triage_score);
  if (Number.isFinite(score) && score > 0) return Math.min(5, Math.ceil(score));
  const type = String(incident.type || "").toLowerCase();
  if (["medical", "fire"].includes(type)) return 3;
  if (["crime", "accident", "disaster"].includes(type)) return 4;
  return 2;
};

const severityStyles = {
  1: "bg-slate-700 text-slate-100",
  2: "bg-blue-700 text-white",
  3: "bg-amber-700 text-white",
  4: "bg-orange-700 text-white",
  5: "bg-red-700 text-white",
};
const severityLabels = { 1: "Low", 2: "Moderate", 3: "Urgent", 4: "Serious", 5: "Critical" };

function ageLabel(createdAt) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000));
  if (!Number.isFinite(seconds)) return "New";
  if (seconds < 60) return `0:${String(seconds).padStart(2, "0")}`;
  return `${Math.floor(seconds / 60)}:${String(Math.floor((seconds % 60) / 1)).padStart(2, "0")}`;
}

export function CurrentIncident({
  incidents,
  selectedIncidentId,
  onSelect,
  onActivate,
  getIncidentId,
  getLocationName,
}) {
  const [filter, setFilter] = useState("All");
  const sortedIncidents = useMemo(
    () => [...incidents].sort((a, b) => severityFor(b) - severityFor(a) || new Date(a.created_at) - new Date(b.created_at)),
    [incidents],
  );
  const visibleIncidents = sortedIncidents.filter((incident) => {
    if (filter === "Unack") return ["Pending", "Received", "New"].includes(incident.status);
    if (filter === "Critical") return severityFor(incident) === 5;
    return true;
  });

  return (
    <section className="flex min-h-0 flex-1 flex-col text-slate-100">
      <header className="shrink-0 border-b border-slate-800 px-3 py-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-bold uppercase tracking-wide text-slate-200">Incident queue</h2>
          <span className="text-[10px] text-slate-400">{incidents.length}</span>
        </div>
        <div className="mt-2 flex gap-1" role="group" aria-label="Filter incident queue">
          {["All", "Unack", "Critical"].map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              aria-pressed={filter === item}
              className={cn(
                "rounded-full px-2 py-1 text-[9px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400",
                filter === item ? "bg-blue-700 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700",
              )}
            >
              {item}
            </button>
          ))}
          <span className="ml-auto hidden items-center text-[9px] text-slate-500 xl:flex">By severity</span>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {visibleIncidents.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs font-semibold text-slate-300">{incidents.length ? "No incidents match this filter." : "No open incidents."}</p>
            {!incidents.length && <p className="mt-1 text-[10px] text-slate-500">New alerts will appear here.</p>}
          </div>
        ) : visibleIncidents.map((incident) => {
          const id = getIncidentId(incident);
          const severity = severityFor(incident);
          const selected = selectedIncidentId === id;
          const location = incident.lat != null && incident.lng != null
            ? getLocationName(incident.lat, incident.lng)
            : incident.location_landmark;
          const unacknowledged = ["Pending", "Received", "New"].includes(incident.status);

          return (
            <article key={id} className={cn("border-l-[3px] border-b border-slate-800/90", selected ? "border-l-blue-500 bg-slate-800" : unacknowledged ? "border-l-red-600 bg-slate-800/70" : "border-l-transparent hover:bg-slate-800/60")}>
              <button type="button" onClick={() => onSelect(incident)} aria-current={selected ? "true" : undefined} className="w-full px-2 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
                <div className="flex items-center justify-between gap-1">
                  <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[9px] font-bold", severityStyles[severity])}>
                    {severity === 5 ? <AlertOctagon size={11} /> : severity === 3 || severity === 4 ? <TriangleAlert size={11} /> : <span aria-hidden="true">■</span>}
                    {severity} {severityLabels[severity]}
                  </span>
                  <span className={cn("inline-flex items-center gap-1 font-mono text-[9px] font-semibold", unacknowledged ? "text-red-300" : "text-slate-400")}>
                    <Clock3 size={10} />{ageLabel(incident.created_at)}{unacknowledged && " !"}
                  </span>
                </div>
                <p className="mt-1 truncate text-[10px] font-semibold text-slate-100">{incident.type} · {String(id || "").slice(-6).toUpperCase()}</p>
                <p className="mt-0.5 flex items-center gap-1 truncate text-[9px] text-slate-400"><MapPin size={10} className="shrink-0" />{location || "Location unconfirmed"} · {incident.status}</p>
                {unacknowledged && <span className="mt-1 inline-flex rounded bg-red-950/70 px-1.5 py-0.5 text-[8px] font-semibold text-red-200">Unacknowledged</span>}
              </button>
              {incident.status === "Pending" && (
                <button type="button" onClick={() => onActivate(id)} className="sr-only" aria-label={`Activate incident ${String(id).slice(-6)}`}>Activate</button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
