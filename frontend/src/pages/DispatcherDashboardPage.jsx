import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Hospital,
  Users,
  Clock,
  BarChart3,
} from "lucide-react";
import { useAuth } from "../components/AuthProvider";
import { apiFetch } from "../lib/api";
import { cn } from "../lib/utils";

function ChangePasswordModal({ onClose }) {
  const [form, setForm] = useState({ current_password: "", new_password: "", confirm_password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (form.new_password !== form.confirm_password) {
      setError("New passwords do not match.");
      return;
    }
    if (form.new_password.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    setLoading(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "PATCH",
        body: { current_password: form.current_password, new_password: form.new_password },
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl border border-warning/30 bg-surface p-6 text-foreground shadow-2xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-black">Change Your Password</h2>
        </div>
        <p className="mb-4 text-xs text-warning">
          You are using a temporary password. Please set a new secure password before continuing.
        </p>
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            required
            placeholder="Current (temporary) password"
            value={form.current_password}
            onChange={(e) => setForm((f) => ({ ...f, current_password: e.target.value }))}
            className="w-full rounded-xl bg-page border border-border px-4 py-3 text-sm text-foreground outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="New password (min 8 chars)"
            value={form.new_password}
            onChange={(e) => setForm((f) => ({ ...f, new_password: e.target.value }))}
            className="w-full rounded-xl bg-page border border-border px-4 py-3 text-sm text-foreground outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Confirm new password"
            value={form.confirm_password}
            onChange={(e) => setForm((f) => ({ ...f, confirm_password: e.target.value }))}
            className="w-full rounded-xl bg-page border border-border px-4 py-3 text-sm text-foreground outline-none"
          />
          {error && <p className="text-sm text-alert">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-warning py-3 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60 transition-colors"
          >
            {loading ? "Updating..." : "Set New Password"}
          </button>
        </form>
      </div>
    </div>
  );
}

export function DispatcherDashboardPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState({ incidents: [], volunteers: [], hospitals: [] });
  const [showChangePassword, setShowChangePassword] = useState(user?.must_change_password === true);

  const loadData = async () => {
    try {
      const [incidents, volunteers, hospitals] = await Promise.all([
        apiFetch("/api/incidents").catch(() => ({ incidents: [] })),
        apiFetch("/api/volunteers/online").catch(() => ({ volunteers: [] })),
        apiFetch("/api/hospitals").catch(() => ({ hospitals: [] })),
      ]);

      setData({
        incidents: incidents.incidents || [],
        volunteers: volunteers.volunteers || [],
        hospitals: hospitals.hospitals || [],
      });
    } catch (error) {
      console.error("Dashboard statistics failed:", error.message);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const activeIncidents = data.incidents.filter((incident) => incident.status !== "Resolved");
  const pendingIncidents = data.incidents.filter((incident) => incident.status === "Pending");
  const resolvedIncidents = data.incidents.filter((incident) => incident.status === "Resolved");

  const cards = [
    { label: "Total incidents", value: data.incidents.length, icon: Activity, tone: "text-alert" },
    { label: "Active incidents", value: activeIncidents.length, icon: AlertTriangle, tone: "text-warning" },
    { label: "Pending dispatch", value: pendingIncidents.length, icon: Clock, tone: "text-severity-urgent" },
    { label: "Online volunteers", value: data.volunteers.length, icon: Users, tone: "text-success" },
    { label: "Hospitals", value: data.hospitals.length, icon: Hospital, tone: "text-sky-400" },
  ];

  return (
    <div className="min-w-0 flex-1 overflow-y-auto p-5 sm:p-8 lg:p-12">
        <div className="mx-auto max-w-7xl">
          {/* Top Header */}
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-xs font-black uppercase tracking-[0.3em] text-alert">
                Dispatcher operations
              </p>
              <h1 className="text-3xl font-black tracking-tight text-foreground sm:text-5xl">
                Good shift, {user?.name || "Dispatcher"}
              </h1>
              <p className="mt-2 text-muted">
                Live situational overview of the QuickReach emergency network.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate("/analytics")}
                className="flex items-center gap-2 rounded-xl bg-surface hover:bg-border px-4 py-3 text-sm font-bold text-foreground border border-border transition-colors"
              >
                <BarChart3 className="h-4 w-4 text-accent" />
                <span>Analytics</span>
              </button>
              <button
                onClick={() => navigate("/incidents")}
                className="flex items-center gap-2 rounded-xl bg-alert px-4 py-3 text-sm font-bold text-white hover:bg-alert-hover transition-colors shadow-lg"
              >
                <span>Open incidents</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Stat Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {cards.map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="rounded-2xl border border-border bg-surface p-5 shadow-sm">
                <div className="mb-5 flex items-center justify-between">
                  <Icon className={cn("h-5 w-5", tone)} />
                  <span className="h-2 w-2 animate-pulse rounded-full bg-success" />
                </div>
                <p className="text-3xl font-black text-foreground">{value}</p>
                <p className="mt-1 text-xs font-bold uppercase tracking-wider text-muted">
                  {label}
                </p>
              </div>
            ))}
          </div>

          {/* Operational Queues & Actions */}
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <div className="mb-5 flex items-center justify-between">
                <h2 className="text-lg font-black text-foreground">Incident status</h2>
                <span className="text-xs text-muted">Live queue</span>
              </div>
              <div className="space-y-4">
                {[
                  { label: "Active response", value: activeIncidents.length, color: "bg-warning" },
                  { label: "Awaiting dispatch", value: pendingIncidents.length, color: "bg-alert" },
                  { label: "Resolved", value: resolvedIncidents.length, color: "bg-success" },
                ].map((item) => (
                  <div key={item.label}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="text-foreground/80">{item.label}</span>
                      <span className="font-bold text-foreground">{item.value}</span>
                    </div>
                    <div className="h-2 rounded-full bg-border">
                      <div
                        className={cn("h-2 rounded-full", item.color)}
                        style={{
                          width: `${
                            data.incidents.length
                              ? Math.max((item.value / data.incidents.length) * 100, 3)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-surface p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-black text-foreground">Dispatcher quick actions</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  onClick={() => navigate("/incidents")}
                  className="rounded-xl border border-border bg-page p-4 text-left text-sm font-bold text-foreground hover:bg-surface transition-colors"
                >
                  Review incident queue
                </button>
                <button
                  onClick={() => navigate("/incidents")}
                  className="rounded-xl border border-border bg-page p-4 text-left text-sm font-bold text-foreground hover:bg-surface transition-colors"
                >
                  Monitor response map
                </button>
                <button
                  onClick={() => navigate("/volunteers")}
                  className="rounded-xl border border-border bg-page p-4 text-left text-sm font-bold text-foreground hover:bg-surface transition-colors"
                >
                  Review volunteer approvals
                </button>
                <button
                  onClick={() => navigate("/hospitals")}
                  className="flex items-center gap-2 rounded-xl bg-alert/10 border border-alert/20 p-4 text-left text-sm font-bold text-alert hover:bg-alert/20 transition-colors"
                >
                  <Hospital className="h-4 w-4" />
                  <span>Manage facilities</span>
                </button>
              </div>
            </section>
          </div>
        </div>

      {showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}
    </div>
  );
}
