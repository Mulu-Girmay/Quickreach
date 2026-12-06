import React, { useState, useMemo } from "react";
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  Check,
  X,
  Phone,
  Mail,
  MapPin,
  Search,
  RefreshCw,
  Shield,
  Activity,
  Ambulance,
  ExternalLink,
} from "lucide-react";
import { cn } from "../../lib/utils";

export function VolunteerManagementTab({
  volunteers = [],
  onUpdateApproval,
  onLocateOnMap,
  onRefresh,
  loading = false,
  onSelectIncident,
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all"); // 'all' | 'online' | 'pending' | 'approved' | 'rejected'
  const [actionLoadingId, setActionLoadingId] = useState(null);

  // Computed metrics
  const totalCount = volunteers.length;
  const onlineCount = volunteers.filter((v) => v.is_online).length;
  const pendingCount = volunteers.filter(
    (v) => v.approval_status === "pending",
  ).length;
  const approvedCount = volunteers.filter(
    (v) => v.approval_status === "approved",
  ).length;
  const activeMissionCount = volunteers.filter(
    (v) => v.active_incident != null,
  ).length;

  // Filtered volunteers
  const filteredVolunteers = useMemo(() => {
    return volunteers.filter((vol) => {
      // Status filter
      if (statusFilter === "online" && !vol.is_online) return false;
      if (statusFilter === "pending" && vol.approval_status !== "pending")
        return false;
      if (statusFilter === "approved" && vol.approval_status !== "approved")
        return false;
      if (statusFilter === "rejected" && vol.approval_status !== "rejected")
        return false;

      // Search term
      if (!searchTerm.trim()) return true;
      const term = searchTerm.toLowerCase();
      const name = (vol.name || "").toLowerCase();
      const email = (vol.email || "").toLowerCase();
      const phone = (vol.phone || "").toLowerCase();
      return name.includes(term) || email.includes(term) || phone.includes(term);
    });
  }, [volunteers, statusFilter, searchTerm]);

  const handleAction = async (id, status) => {
    setActionLoadingId(id);
    try {
      await onUpdateApproval(id, status);
    } finally {
      setActionLoadingId(null);
    }
  };

  const formatLastActive = (dateStr) => {
    if (!dateStr) return "Never";
    const date = new Date(dateStr);
    const diffMs = Date.now() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    if (diffMins < 2) return "Just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-page p-4 sm:p-6 lg:p-8 text-foreground">
      {/* Header and Quick Stats */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-alert/20 p-2 border border-alert/30 text-alert">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-black tracking-tight sm:text-2xl text-foreground">
                Volunteer Network Management
              </h1>
              <p className="text-xs text-muted">
                Monitor live availability, review applications, and track active responders.
              </p>
            </div>
          </div>
        </div>

        {onRefresh && (
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl bg-border hover:bg-border px-3 py-2 text-xs font-bold text-foreground border border-border transition-colors disabled:opacity-50"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
            <span>Refresh</span>
          </button>
        )}
      </div>

      {/* Metrics Cards */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider">Total</span>
            <Users className="h-4 w-4 text-muted" />
          </div>
          <p className="text-2xl font-black text-foreground">{totalCount}</p>
          <span className="text-[10px] text-muted">Registered Responders</span>
        </div>

        <div className="rounded-2xl border border-success/20 bg-success/5 p-4 shadow-sm">
          <div className="flex items-center justify-between text-success mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider">Online Now</span>
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-success"></span>
            </span>
          </div>
          <p className="text-2xl font-black text-success">{onlineCount}</p>
          <span className="text-[10px] text-success/80">Available on Call</span>
        </div>

        <div className="rounded-2xl border border-warning/20 bg-warning/5 p-4 shadow-sm">
          <div className="flex items-center justify-between text-warning mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider">Pending Review</span>
            <Clock className="h-4 w-4 text-warning" />
          </div>
          <p className="text-2xl font-black text-warning">{pendingCount}</p>
          <span className="text-[10px] text-warning/80">
            {pendingCount > 0 ? "Requires approval" : "All reviewed"}
          </span>
        </div>

        <div className="rounded-2xl border border-accent/20 bg-accent/5 p-4 shadow-sm">
          <div className="flex items-center justify-between text-accent mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider">Active Missions</span>
            <Ambulance className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-black text-accent">{activeMissionCount}</p>
          <span className="text-[10px] text-accent/80">Currently Dispatched</span>
        </div>

        <div className="col-span-2 sm:col-span-1 rounded-2xl border border-border bg-surface p-4 shadow-sm">
          <div className="flex items-center justify-between text-muted mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider">Approved</span>
            <Shield className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-black text-foreground">{approvedCount}</p>
          <span className="text-[10px] text-muted">Certified Responders</span>
        </div>
      </div>

      {/* Search and Filter Bar */}
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="Search volunteers by name, phone, or email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full rounded-xl bg-border py-2 pl-10 pr-4 text-xs font-medium text-foreground placeholder:text-muted outline-none focus:ring-1 focus:ring-alert"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted hover:text-foreground"
            >
              ✕
            </button>
          )}
        </div>

        {/* Status Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto">
          {[
            { id: "all", label: "All" },
            { id: "online", label: "🟢 Online" },
            { id: "pending", label: `⏳ Pending (${pendingCount})` },
            { id: "approved", label: "✅ Approved" },
            { id: "rejected", label: "❌ Rejected" },
          ].map((chip) => (
            <button
              key={chip.id}
              onClick={() => setStatusFilter(chip.id)}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-bold transition-all",
                statusFilter === chip.id
                  ? "bg-alert text-foreground shadow-md shadow-alert/20"
                  : "bg-border text-muted hover:bg-border hover:text-foreground",
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Volunteers Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-xl">
        {loading && volunteers.length === 0 ? (
          <div className="py-20 text-center text-muted">
            <RefreshCw className="mx-auto mb-3 h-8 w-8 animate-spin text-red-500" />
            <p className="text-sm font-bold">Loading volunteer roster...</p>
          </div>
        ) : filteredVolunteers.length === 0 ? (
          <div className="py-16 text-center">
            <Users className="mx-auto mb-3 h-10 w-10 text-muted" />
            <h3 className="text-base font-bold text-foreground">No volunteers match your criteria</h3>
            <p className="mt-1 text-xs text-muted">
              Try adjusting your filter or search query.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-page 60 text-[10px] font-black uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-5 py-3.5">Volunteer</th>
                  <th className="px-4 py-3.5">Contact</th>
                  <th className="px-4 py-3.5">Live Status</th>
                  <th className="px-4 py-3.5">Approval</th>
                  <th className="px-4 py-3.5">Mission / Assignment</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredVolunteers.map((vol) => {
                  const isActionLoading = actionLoadingId === vol._id;
                  const hasLocation =
                    Number.isFinite(Number(vol.lat)) &&
                    Number.isFinite(Number(vol.lng));

                  return (
                    <tr
                      key={vol._id}
                      className="hover:bg-surface transition-colors"
                    >
                      {/* Name & Role */}
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-alert/20 to-surface border border-alert/30 text-xs font-black text-alert">
                            {vol.name
                              ? vol.name
                                  .split(" ")
                                  .map((n) => n[0])
                                  .join("")
                                  .slice(0, 2)
                                  .toUpperCase()
                              : "V"}
                          </div>
                          <div>
                            <p className="font-bold text-foreground text-sm">{vol.name}</p>
                            <span className="text-[10px] text-muted">
                              Registered{" "}
                              {vol.created_at
                                ? new Date(vol.created_at).toLocaleDateString([], {
                                    month: "short",
                                    day: "numeric",
                                    year: "numeric",
                                  })
                                : "N/A"}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Contact Info */}
                      <td className="px-4 py-4 space-y-1">
                        <div className="flex items-center gap-1.5 text-foreground">
                          <Mail className="h-3 w-3 text-muted shrink-0" />
                          <span className="truncate max-w-[160px] text-[11px]">{vol.email}</span>
                        </div>
                        {vol.phone ? (
                          <div className="flex items-center gap-1.5 text-foreground">
                            <Phone className="h-3 w-3 text-success shrink-0" />
                            <a
                              href={`tel:${vol.phone}`}
                              className="text-[11px] text-success hover:underline"
                            >
                              {vol.phone}
                            </a>
                          </div>
                        ) : (
                          <span className="text-[10px] text-muted">No phone</span>
                        )}
                      </td>

                      {/* Live Status (Online/Offline) */}
                      <td className="px-4 py-4">
                        {vol.is_online ? (
                          <div className="flex items-center gap-2">
                            <span className="relative flex h-2 w-2">
                              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                              <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
                            </span>
                            <span className="font-bold text-success text-[11px]">Online</span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-border"></span>
                            <div className="text-[10px] text-muted">
                              <span className="block font-medium">Offline</span>
                              <span>{formatLastActive(vol.last_active)}</span>
                            </div>
                          </div>
                        )}
                      </td>

                      {/* Approval Status */}
                      <td className="px-4 py-4">
                        {vol.approval_status === "approved" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-success border border-success/20">
                            <Check className="h-3 w-3" /> Approved
                          </span>
                        ) : vol.approval_status === "pending" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-warning/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-warning border border-warning/30 animate-pulse">
                            <Clock className="h-3 w-3" /> Pending Review
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-alert/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-alert border border-alert/20">
                            <X className="h-3 w-3" /> Rejected
                          </span>
                        )}
                      </td>

                      {/* Mission / Active Incident */}
                      <td className="px-4 py-4">
                        {vol.active_incident ? (
                          <button
                            onClick={() => onSelectIncident?.(vol.active_incident)}
                            className="group flex items-center gap-1.5 rounded-lg bg-alert/10 border border-alert/20 px-2.5 py-1 text-left text-[11px] font-bold text-alert hover:bg-red-500/20 transition-colors"
                          >
                            <Ambulance className="h-3.5 w-3.5 shrink-0 animate-pulse" />
                            <span className="truncate max-w-[130px]">
                              {vol.active_incident.type} emergency
                            </span>
                            <ExternalLink className="h-3 w-3 opacity-60 group-hover:opacity-100" />
                          </button>
                        ) : vol.is_online && vol.approval_status === "approved" ? (
                          <span className="text-[11px] font-semibold text-success/90 flex items-center gap-1">
                            <Activity className="h-3 w-3" /> Available for dispatch
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted">—</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Map Pin Button */}
                          {hasLocation && onLocateOnMap && (
                            <button
                              onClick={() => onLocateOnMap(vol)}
                              title="Locate volunteer on live map"
                              className="rounded-lg bg-border p-1.5 text-muted hover:bg-border hover:text-foreground transition-colors"
                            >
                              <MapPin className="h-4 w-4 text-alert" />
                            </button>
                          )}

                          {/* Approval toggles */}
                          {vol.approval_status === "pending" ? (
                            <>
                              <button
                                onClick={() => handleAction(vol._id, "approved")}
                                disabled={isActionLoading}
                                className="flex items-center gap-1 rounded-lg bg-success hover:bg-success px-2.5 py-1.5 text-[11px] font-bold text-foreground transition-colors disabled:opacity-50"
                                title="Approve volunteer"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                onClick={() => handleAction(vol._id, "rejected")}
                                disabled={isActionLoading}
                                className="flex items-center gap-1 rounded-lg bg-border hover:bg-alert/10 px-2.5 py-1.5 text-[11px] font-bold text-alert transition-colors disabled:opacity-50"
                                title="Reject application"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                            </>
                          ) : vol.approval_status === "approved" ? (
                            <button
                              onClick={() => handleAction(vol._id, "rejected")}
                              disabled={isActionLoading}
                              className="rounded-lg bg-border hover:bg-alert/20 px-2 py-1 text-[10px] font-bold text-muted hover:text-alert transition-colors disabled:opacity-50"
                              title="Revoke approval"
                            >
                              Revoke
                            </button>
                          ) : (
                            <button
                              onClick={() => handleAction(vol._id, "approved")}
                              disabled={isActionLoading}
                              className="rounded-lg bg-success/10 hover:bg-success px-2.5 py-1 text-[10px] font-bold text-success hover:text-foreground transition-colors disabled:opacity-50"
                              title="Re-approve volunteer"
                            >
                              Re-Approve
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
