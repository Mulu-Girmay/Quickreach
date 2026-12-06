import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCircle2, Clock3, MapPin, UserRound } from "lucide-react";
import { CitizenPageShell } from "../design/shells";
import { useAuth } from "../components/AuthProvider";

const ALERTS_KEY = "quickreach_my_alerts";

function loadAlerts() {
  try { return JSON.parse(localStorage.getItem(ALERTS_KEY) || "[]"); }
  catch { return []; }
}

function PortalShell({ title, children }) {
  return <CitizenPageShell title={title}>{children}</CitizenPageShell>;
}

export function MyAlertsPage() {
  const [alerts, setAlerts] = useState(loadAlerts);
  useEffect(() => { const update = () => setAlerts(loadAlerts()); window.addEventListener("storage", update); return () => window.removeEventListener("storage", update); }, []);
  return <PortalShell title="My alerts">
    <section className="rounded-xl border border-border bg-page p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Alert history</h2><span className="text-xs text-muted">{alerts.length} total</span></div>
      {alerts.length ? <div className="grid gap-3 md:grid-cols-2">{alerts.map((alert) => <article key={alert.id} className="rounded-xl border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs text-muted">QR-{String(alert.id).slice(-6).toUpperCase()}</p><h3 className="mt-1 font-semibold">{alert.type || "Emergency alert"}</h3></div>{alert.status && alert.status !== "Online" && <span className="rounded-full bg-[var(--color-ok-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--color-ok-text)] border border-[var(--color-ok-border)]">{alert.status}</span>}</div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><MapPin size={13}/>{alert.location || "Location shared with responders"}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Clock3 size={13}/>{new Date(alert.createdAt).toLocaleString()}</p>
        <Link className="mt-3 inline-flex min-h-10 items-center font-semibold text-accent underline" to={`/track/${encodeURIComponent(alert.id)}?token=${encodeURIComponent(alert.token || "")}`}>View response updates</Link>
      </article>)}</div> : <div className="grid justify-items-center gap-2 py-12 text-center"><CheckCircle2 className="text-border" size={30}/><h2 className="font-semibold">No alerts yet</h2><p className="max-w-sm text-sm text-muted">Alerts you submit on this device will appear here so you can return to their response updates.</p><Link to="/" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Return home</Link></div>}
    </section>
  </PortalShell>;
}

export function CitizenProfilePage() {
  const { user } = useAuth();
  const [name, setName] = useState(() => { try { return JSON.parse(localStorage.getItem("quickreach_citizen_profile") || "{}").name || ""; } catch { return ""; } });
  const [email, setEmail] = useState(() => { try { return JSON.parse(localStorage.getItem("quickreach_citizen_profile") || "{}").email || ""; } catch { return ""; } });
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (user) { setName(user.name || ""); setEmail(user.email || ""); } }, [user]);
  return <PortalShell title="Profile">
    <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="rounded-xl border border-border bg-page p-4 sm:p-5"><h2 className="mb-4 font-semibold">Personal information</h2><form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); localStorage.setItem("quickreach_citizen_profile", JSON.stringify({ name, email })); setSaved(true); }}>
        <label className="grid gap-1.5 text-sm">Full name<input value={name} onChange={(event) => setName(event.target.value)} className="min-h-11 rounded-lg border border-border bg-surface px-3 text-foreground placeholder:text-muted" placeholder="Your name"/></label>
        <label className="grid gap-1.5 text-sm">Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="min-h-11 rounded-lg border border-border bg-surface px-3 text-foreground placeholder:text-muted" placeholder="you@example.com"/></label>
        <p className="text-xs text-muted sm:col-span-2">Profile details are saved on this device for this browser.</p>
        <div className="flex items-center gap-3 sm:col-span-2"><button className="min-h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-white">Save changes</button>{saved && <span role="status" className="text-xs text-success">Saved on this device</span>}</div>
      </form></div>
      <aside className="rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4"><h2 className="font-semibold text-[var(--color-danger-text)]">Need urgent help?</h2><p className="mt-1 text-sm text-[var(--color-danger-text)]">Use QuickReach to send an alert. If you cannot connect, call your local emergency service.</p><Link to="/" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-alert px-4 text-sm font-semibold text-white">Send alert</Link></aside>
    </section>
  </PortalShell>;
}
