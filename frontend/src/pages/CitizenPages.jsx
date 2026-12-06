import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCircle2, Clock3, MapPin, UserRound } from "lucide-react";
import { PublicShell } from "../design/shells";
import { useAuth } from "../components/AuthProvider";

const ALERTS_KEY = "quickreach_my_alerts";

function loadAlerts() {
  try { return JSON.parse(localStorage.getItem(ALERTS_KEY) || "[]"); }
  catch { return []; }
}

function PortalShell({ title, icon: Icon, children }) {
  return <PublicShell showEmergencyFooter={false}>
    <div className="min-h-[calc(100dvh-120px)] bg-slate-50 md:flex">
      <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white p-4 md:block">
        <Link to="/" className="mb-6 flex items-center gap-2 font-bold"><span className="grid h-7 w-7 place-items-center rounded-lg bg-red-700 text-white">✱</span>QuickReach</Link>
        <nav className="grid gap-1 text-sm"><Link className="rounded-lg px-3 py-2.5 hover:bg-slate-100" to="/my-alerts">My alerts</Link><Link className="rounded-lg px-3 py-2.5 hover:bg-slate-100" to="/profile">Profile</Link></nav>
      </aside>
      <div className="mx-auto w-full max-w-5xl p-4 pb-20 sm:p-6 md:pb-8">
        <header className="mb-5 flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-blue-700"><Icon size={20}/></span><div><p className="text-xs text-slate-500">QuickReach account</p><h1 className="text-xl font-bold text-slate-900">{title}</h1></div></header>
        {children}
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid h-14 grid-cols-3 border-t border-slate-200 bg-white text-xs md:hidden"><Link className="grid place-items-center text-blue-700" to="/">⌂<span>Home</span></Link><Link className="grid place-items-center" to="/my-alerts"><Bell size={16}/><span>My alerts</span></Link><Link className="grid place-items-center" to="/profile"><UserRound size={16}/><span>Profile</span></Link></nav>
    </div>
  </PublicShell>;
}

export function MyAlertsPage() {
  const [alerts, setAlerts] = useState(loadAlerts);
  useEffect(() => { const update = () => setAlerts(loadAlerts()); window.addEventListener("storage", update); return () => window.removeEventListener("storage", update); }, []);
  return <PortalShell title="My alerts" icon={Bell}>
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Alert history</h2><span className="text-xs text-slate-500">{alerts.length} total</span></div>
      {alerts.length ? <div className="grid gap-3 md:grid-cols-2">{alerts.map((alert) => <article key={alert.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-500">QR-{String(alert.id).slice(-6).toUpperCase()}</p><h3 className="mt-1 font-semibold">{alert.type || "Emergency alert"}</h3></div><span className="rounded-full bg-green-100 px-2 py-1 text-[11px] font-semibold text-green-800">{alert.status || "Sent"}</span></div>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600"><MapPin size={13}/>{alert.location || "Location shared with responders"}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 size={13}/>{new Date(alert.createdAt).toLocaleString()}</p>
        <Link className="mt-3 inline-flex min-h-10 items-center font-semibold text-blue-700 underline" to={`/track/${encodeURIComponent(alert.id)}?token=${encodeURIComponent(alert.token || "")}`}>View response updates</Link>
      </article>)}</div> : <div className="grid justify-items-center gap-2 py-12 text-center"><CheckCircle2 className="text-slate-300" size={30}/><h2 className="font-semibold">No alerts yet</h2><p className="max-w-sm text-sm text-slate-500">Alerts you submit on this device will appear here so you can return to their response updates.</p><Link to="/" className="mt-2 inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white">Return home</Link></div>}
    </section>
  </PortalShell>;
}

export function CitizenProfilePage() {
  const { user } = useAuth();
  const [name, setName] = useState(() => { try { return JSON.parse(localStorage.getItem("quickreach_citizen_profile") || "{}").name || ""; } catch { return ""; } });
  const [email, setEmail] = useState(() => { try { return JSON.parse(localStorage.getItem("quickreach_citizen_profile") || "{}").email || ""; } catch { return ""; } });
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (user) { setName(user.name || ""); setEmail(user.email || ""); } }, [user]);
  return <PortalShell title="Profile" icon={UserRound}>
    <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="mb-4 font-semibold">Personal information</h2><form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); localStorage.setItem("quickreach_citizen_profile", JSON.stringify({ name, email })); setSaved(true); }}>
        <label className="grid gap-1.5 text-sm">Full name<input value={name} onChange={(event) => setName(event.target.value)} className="min-h-11 rounded-lg border border-slate-300 px-3" placeholder="Your name"/></label>
        <label className="grid gap-1.5 text-sm">Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="min-h-11 rounded-lg border border-slate-300 px-3" placeholder="you@example.com"/></label>
        <p className="text-xs text-slate-500 sm:col-span-2">Profile details are saved on this device for this browser.</p>
        <div className="flex items-center gap-3 sm:col-span-2"><button className="min-h-11 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white">Save changes</button>{saved && <span role="status" className="text-xs text-green-700">Saved on this device</span>}</div>
      </form></div>
      <aside className="rounded-xl border border-red-200 bg-red-50 p-4"><h2 className="font-semibold text-red-900">Need urgent help?</h2><p className="mt-1 text-sm text-red-800">Use QuickReach to send an alert. If you cannot connect, call your local emergency service.</p><Link to="/" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-red-700 px-4 text-sm font-semibold text-white">Send alert</Link></aside>
    </section>
  </PortalShell>;
}
