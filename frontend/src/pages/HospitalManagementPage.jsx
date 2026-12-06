import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Building2, MapPin, Pencil, Plus, Save, X } from "lucide-react";
import { apiFetch } from "../lib/api";
import { AppAlert } from "../design/ui";

const emptyForm = { agency_id: "", name: "", lat: "", lng: "", capacity: "", available_beds: "", contact: "" };

export function HospitalManagementPage() {
  const [agencies, setAgencies] = useState([]);
  const [facilities, setFacilities] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [legacyMode, setLegacyMode] = useState(false);
  const [error, setError] = useState("");

  const loadFacilities = useCallback(async () => {
    try {
      let availableAgencies = [];
      try {
        const agencyPayload = await apiFetch("/api/agencies");
        availableAgencies = agencyPayload.agencies || [];
      } catch (agencyError) {
        if (agencyError?.status !== 404) throw agencyError;
      }
      setAgencies(availableAgencies);
      if (availableAgencies.length) {
        setLegacyMode(false);
        const results = await Promise.allSettled(
          availableAgencies.map((agency) => apiFetch(`/api/agencies/${agency._id}/facilities`)),
        );
        const loaded = results
          .filter((result) => result.status === "fulfilled")
          .flatMap((result) => result.value.facilities || []);
        const allFailed = results.length > 0 && results.every((result) => result.status === "rejected");
        if (allFailed) {
          const firstFailure = results.find((result) => result.status === "rejected");
          throw firstFailure?.reason || new Error("Could not load facilities.");
        }
        setFacilities(loaded);
      } else {
        setLegacyMode(true);
        const payload = await apiFetch("/api/hospitals");
        setFacilities(payload.hospitals || []);
      }
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Could not load facilities right now.");
    }
  }, []);

  useEffect(() => { loadFacilities(); }, [loadFacilities]);

  const submit = async (event) => {
    event.preventDefault();
    const body = {
      ...form,
      lat: Number(form.lat),
      lng: Number(form.lng),
      capacity: form.capacity === "" ? undefined : Number(form.capacity),
      available_beds: form.available_beds === "" ? undefined : Number(form.available_beds),
    };
    if (body.capacity !== undefined && (!Number.isFinite(body.capacity) || body.capacity < 0)) return setError("Total capacity must be zero or greater.");
    if (body.available_beds !== undefined && (!Number.isFinite(body.available_beds) || body.available_beds < 0 || (body.capacity !== undefined && body.available_beds > body.capacity))) return setError("Available beds must be between zero and total capacity.");
    try {
      if (legacyMode) {
        await apiFetch(editingId ? `/api/hospitals/${editingId}` : "/api/hospitals", { method: editingId ? "PATCH" : "POST", body });
      } else if (editingId) {
        await apiFetch(`/api/agencies/facilities/${editingId}`, { method: "PATCH", body });
      } else {
        if (!form.agency_id) throw new Error("Select the agency responsible for this facility.");
        await apiFetch(`/api/agencies/${form.agency_id}/facilities`, { method: "POST", body });
      }
      setForm({ ...emptyForm, agency_id: agencies[0]?._id || "" });
      setEditingId(null);
      setShowForm(false);
      await loadFacilities();
    } catch (saveError) {
      setError(saveError.message || "Could not save facility.");
    }
  };

  const edit = (facility) => {
    setEditingId(facility._id);
    setForm({ agency_id: String(facility.agency_id || ""), name: facility.name || "", lat: facility.lat ?? "", lng: facility.lng ?? "", capacity: facility.capacity ?? "", available_beds: facility.available_beds ?? "", contact: facility.contact || "" });
    setShowForm(true);
  };
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const agencyNames = new Map(agencies.map((agency) => [String(agency._id), agency.name]));

  return (
    <div className="min-w-0 flex-1">
      <div>
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-black uppercase tracking-[0.3em] text-alert">Agency operations</p>
            <h1 className="text-3xl font-black text-foreground">Facilities and capacity</h1>
            <p className="mt-2 text-muted">Keep facility location and bed availability current for emergency routing.</p>
          </div>
          <button
            onClick={() => { setEditingId(null); setForm({ ...emptyForm, agency_id: agencies[0]?._id || "" }); setShowForm(true); }}
            className="flex min-h-11 items-center gap-2 rounded-xl bg-alert px-4 py-3 text-sm font-bold text-white hover:bg-alert-hover"
          >
            <Plus className="h-4 w-4" /> Add facility
          </button>
        </div>

        {error && (
          <AppAlert
            variant="error"
            title="Facilities unavailable"
            message={error}
            onRetry={() => void loadFacilities()}
            onDismiss={() => setError("")}
            className="mb-5"
          />
        )}

        {showForm && (
          <form onSubmit={submit} className="mb-6 rounded-2xl border border-border bg-surface p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-black text-foreground">{editingId ? "Update facility" : "Add facility"}</h2>
              <button type="button" aria-label="Close facility form" onClick={() => setShowForm(false)}>
                <X className="h-5 w-5 text-muted" />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {!legacyMode && (
                <label className="text-xs font-bold text-muted">Agency
                  <select required value={form.agency_id} disabled={Boolean(editingId)} onChange={(event) => update("agency_id", event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-page px-3 py-3 text-sm text-foreground">
                    <option value="">Select agency</option>
                    {agencies.map((agency) => <option key={agency._id} value={agency._id}>{agency.name} · {agency.type}</option>)}
                  </select>
                </label>
              )}
              {[["name", "Facility name", "text"], ["lat", "Latitude", "number"], ["lng", "Longitude", "number"], ["capacity", "Total beds", "number"], ["available_beds", "Available beds", "number"], ["contact", "Contact", "text"]].map(([key, label, type]) => (
                <label key={key} className="text-xs font-bold text-muted">{label}
                  <input
                    required={["name", "lat", "lng"].includes(key)}
                    min={type === "number" && ["capacity", "available_beds"].includes(key) ? 0 : undefined}
                    type={type}
                    step={type === "number" ? "any" : undefined}
                    value={form[key]}
                    onChange={(event) => update(key, event.target.value)}
                    className="mt-1 w-full rounded-xl border border-border bg-page px-3 py-3 text-sm text-foreground outline-none focus:border-alert"
                  />
                </label>
              ))}
            </div>
            <button className="mt-4 flex min-h-11 items-center gap-2 rounded-xl bg-success px-4 py-3 text-sm font-bold text-white hover:opacity-90">
              <Save className="h-4 w-4" /> Save facility
            </button>
          </form>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {facilities.map((facility) => {
            const capacity = Number(facility.capacity || 0);
            const beds = Number(facility.available_beds || 0);
            const percentage = capacity ? Math.max(0, Math.min(100, (beds / capacity) * 100)) : 0;
            return (
              <article key={facility._id} className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex items-start justify-between">
                  <div className="flex gap-3">
                    <div className="rounded-xl bg-accent/10 p-3 text-accent">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-foreground">{facility.name}</h2>
                      <p className="mt-1 text-xs text-muted">{agencyNames.get(String(facility.agency_id)) || "Legacy facility"}</p>
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted"><MapPin className="h-3 w-3" /> {facility.lat}, {facility.lng}</p>
                    </div>
                  </div>
                  <button onClick={() => edit(facility)} aria-label={`Edit ${facility.name}`} className="rounded-lg border border-border bg-page p-2 text-muted hover:text-foreground">
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-5 flex justify-between text-sm">
                  <span className="text-muted">Available beds</span>
                  <strong className="text-foreground">{beds}{capacity ? ` / ${capacity}` : ""}</strong>
                </div>
                <div className="mt-2 h-2 rounded-full bg-border">
                  <div className={`h-2 rounded-full ${percentage < 20 ? "bg-alert" : "bg-success"}`} style={{ width: `${percentage}%` }} />
                </div>
                {facility.capacity_stale && (
                  <p role="status" className="mt-3 flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2 text-xs text-warning">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {facility.capacity_updated_at ? `Bed count may be stale (updated ${new Date(facility.capacity_updated_at).toLocaleString()}).` : "Bed count has not been confirmed yet."}
                  </p>
                )}
                {!facility.capacity_stale && facility.capacity_updated_at && <p className="mt-3 text-xs text-muted">Beds updated {new Date(facility.capacity_updated_at).toLocaleString()}</p>}
                {facility.contact && <p className="mt-3 text-xs text-muted">Contact: {facility.contact}</p>}
              </article>
            );
          })}
        </div>

        {!facilities.length && (
          <div className="rounded-2xl border border-border bg-surface p-12 text-center text-muted">
            No facilities have been added yet.
          </div>
        )}
      </div>
    </div>
  );
}
