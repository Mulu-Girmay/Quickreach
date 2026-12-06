import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { WifiOff, RefreshCw } from "lucide-react";
import { PublicShell } from "../design/shells";

export function OfflinePage() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  return <PublicShell showEmergencyFooter={false}><main className="grid min-h-[calc(100dvh-120px)] place-items-center bg-surface px-4 py-10">
    <section className="w-full max-w-lg rounded-2xl border border-border bg-page p-6 text-center shadow-sm sm:p-9">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--color-icon-warn-bg)] text-[var(--color-icon-warn-text)]"><WifiOff size={25}/></span>
      <h1 className="mt-4 text-xl font-bold">{online ? "Connection restored" : "You are offline"}</h1>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted">{online ? "You can retry the page now. Any saved alert will sync when possible." : "QuickReach cannot reach the network right now. Your saved information stays on this device. Use an official emergency number if you need immediate help."}</p>
      <div className="mt-5 grid gap-2 sm:grid-cols-2"><button onClick={() => window.location.reload()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white"><RefreshCw size={15}/>Retry connection</button><Link to="/" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold">Return home</Link></div>
      <div className="mt-6 grid grid-cols-3 gap-2 border-t border-border pt-4 text-xs"><a className="rounded-lg border border-border p-2 font-semibold" href="tel:907">Ambulance · 907</a><a className="rounded-lg border border-border p-2 font-semibold" href="tel:939">Fire · 939</a><a className="rounded-lg border border-border p-2 font-semibold" href="tel:991">Police · 991</a></div>
    </section>
  </main></PublicShell>;
}
