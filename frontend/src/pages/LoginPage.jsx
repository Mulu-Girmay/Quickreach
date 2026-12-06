import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../components/AuthProvider";
import { ShieldAlert, HeartHandshake, Shield, AlertTriangle } from "lucide-react";
import { PublicShell } from "../design/shells";
import { apiFetch } from "../lib/api";

function AuthShell({ title, subtitle, children }) {
  return (
    <PublicShell showEmergencyFooter={false} showHeader={false}>
      <div className="flex min-h-[calc(100dvh-104px)] items-center justify-center px-4 py-8">
        <section className="w-full max-w-[420px] rounded-xl border border-border bg-page p-5 shadow-sm sm:p-7">
          <div className="mb-4 flex items-center gap-2 text-accent"><ShieldAlert className="h-5 w-5" /><span className="text-xs font-bold">QuickReach account</span></div>
          <h1 className="mb-1 text-xl font-bold text-foreground">{title}</h1>
          <p className="mb-5 text-sm text-muted">{subtitle}</p>
          {children}
        </section>
      </div>
      <footer className="border-t border-border px-4 py-3 text-center text-xs text-muted">QuickReach Emergency Response · <Link to="/privacy" className="underline">Privacy</Link> · <Link to="/terms" className="underline">Terms</Link></footer>
    </PublicShell>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { error: authError, data } = await signIn(email, password);
      if (authError) {
        setError(authError.message);
        return;
      }
      const role = String(
        data?.user?.role || data?.volunteer?.role || "citizen",
      ).toLowerCase();
      if (role === "super_admin" || role === "admin") {
        navigate("/admin");
      } else if (role === "dispatcher") {
        navigate("/dispatcher");
      } else if (role === "volunteer") {
        navigate("/volunteer");
      } else {
        navigate("/panic");
      }
    } catch (err) {
      setError(err?.message || "Sign in failed. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Authorized Sign In"
      subtitle="Access role-protected dispatch and responder dashboards."
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            Email Address
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@quickreach.com"
            className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            Password
          </label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent"
          />
        </div>

        <div className="flex justify-end"><Link to="/forgot-password" className="text-xs font-semibold text-accent underline">Forgot password?</Link></div>
        {error && <p role="alert" className="pt-1 text-xs text-alert">{error}</p>}

        <button
          disabled={loading}
          className="min-h-11 w-full rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 mt-2"
        >
          {loading ? "Signing In..." : "Sign In to Operations"}
        </button>

        <div className="space-y-2.5 border-t border-border pt-4 text-center text-xs">
          <p className="text-muted">New here? <Link to="/signup" className="font-bold text-accent underline">Create an account</Link></p>
          <div className="pt-2">
            <Link
              to="/"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3.5 py-2 text-xs font-semibold text-alert transition-colors hover:opacity-80"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Reporting an Emergency? No account needed</span>
            </Link>
          </div>
        </div>
      </form>
    </AuthShell>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [searchParams] = useSearchParams();
  const initialType = searchParams.get("role") === "volunteer" ? "volunteer" : "";
  const [accountType, setAccountType] = useState(initialType);
  const [step, setStep] = useState(initialType ? 2 : 1);
  const [form, setForm] = useState({ name: "", email: "", password: "", phone: "", credentials: "", skills: [], agencyId: "" });
  const [agencies, setAgencies] = useState([]);
  const [agenciesLoading, setAgenciesLoading] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (accountType !== "volunteer") return undefined;
    let active = true;
    setAgenciesLoading(true);
    apiFetch("/api/agencies/public-options", { auth: false })
      .then((payload) => { if (active) setAgencies(payload.agencies || []); })
      .catch((err) => { if (active) setError(err.message || "Agencies could not be loaded."); })
      .finally(() => { if (active) setAgenciesLoading(false); });
    return () => { active = false; };
  }, [accountType]);

  const selectedAgency = agencies.find((a) => String(a._id) === form.agencyId);
  const agencySkill = selectedAgency?.type === "health" ? "health" : selectedAgency?.type === "fire" ? "fire_safety" : null;

  const continueRegistration = () => {
    if (!accountType) return;
    setStep(2);
  };

  const registerCitizen = async (event) => {
    event.preventDefault();
    setError(""); setLoading(true);
    try {
      await signUp({ email: form.email, password: form.password, name: form.name, account_type: "citizen" });
      navigate("/verify-email", { state: { email: form.email } });
    } catch (err) { setError(err.message || "Your account could not be created."); }
    finally { setLoading(false); }
  };

  const registerVolunteer = async (event) => {
    event.preventDefault();
    setError("");
    if (!form.name.trim()) { setError("Enter your full name."); return; }
    if (!form.skills.length) { setError("Select at least one responder skill."); return; }
    if (!form.agencyId) { setError("Choose the agency you are applying to."); return; }
    setLoading(true);
    try {
      await signUp({ email: form.email, password: form.password, name: form.name.trim(), phone: form.phone.trim(), skills: form.skills, credentials: form.credentials.split(",").map((s) => s.trim()).filter(Boolean), agency_id: form.agencyId });
      navigate("/verify-email", { state: { email: form.email } });
    } catch (err) { setError(err.message || "Your account could not be created."); }
    finally { setLoading(false); }
  };

  const inputClass = "min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent";

  if (step === 1) {
    return (
      <AuthShell title="Create account" subtitle="Choose the account type that fits you.">
        <div className="space-y-3">
          {[{ id: "citizen", icon: AlertTriangle, title: "Citizen", detail: "Manage alerts and your account details." }, { id: "volunteer", icon: HeartHandshake, title: "First responder", detail: "Apply to respond to nearby emergencies." }].map((option) => (
            <button type="button" key={option.id} onClick={() => setAccountType(option.id)} aria-pressed={accountType === option.id} className={`flex min-h-16 w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${accountType === option.id ? "border-accent bg-[var(--color-icon-accent-bg)]" : "border-border hover:bg-surface"}`}>
              <option.icon size={20} className={accountType === option.id ? "text-accent" : "text-muted"} />
              <span className="flex-1"><b className="block text-sm">{option.title}</b><span className="text-xs text-muted">{option.detail}</span></span>
              <span className="text-lg text-accent">›</span>
            </button>
          ))}
          <button type="button" onClick={continueRegistration} disabled={!accountType} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">Continue</button>
          <p className="pt-2 text-center text-xs text-muted">Already have an account? <Link className="font-semibold text-accent underline" to="/login">Sign in</Link></p>
        </div>
      </AuthShell>
    );
  }

  if (accountType === "volunteer") {
    return (
      <AuthShell title="Create responder account" subtitle="Apply to join your local response network.">
        <div className="mb-4 flex items-center gap-2 text-accent"><HeartHandshake size={20} /><span className="text-xs font-semibold">Volunteer responder</span></div>
        <form onSubmit={registerVolunteer} className="space-y-3">
          <Field label="Full name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Your full name" className={inputClass} /></Field>
          <Field label="Agency">
            <select required value={form.agencyId} onChange={(e) => { const next = agencies.find((a) => a._id === e.target.value); setForm({ ...form, agencyId: e.target.value, skills: next ? [next.type === "health" ? "health" : "fire_safety"] : [] }); }} disabled={agenciesLoading || !agencies.length} className={inputClass}>
              <option value="">{agenciesLoading ? "Loading agencies…" : agencies.length ? "Choose an agency" : "No active agencies available"}</option>
              {agencies.map((a) => <option value={a._id} key={a._id}>{a.name} · {a.type.replaceAll("_", " ")}</option>)}
            </select>
            <span className="text-[11px] font-normal text-muted">Your application will be reviewed by the selected agency.</span>
          </Field>
          <Field label="Responder skill">
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {agencySkill ? <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-xs"><input type="checkbox" checked={form.skills.includes(agencySkill)} onChange={(e) => setForm({ ...form, skills: e.target.checked ? [agencySkill] : [] })} className="h-4 w-4 accent-accent" />{agencySkill === "health" ? "Health / first aid" : "Fire safety"}</label> : <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs font-normal text-muted">Choose an agency to see its responder skill.</p>}
            </div>
            <span className="text-[11px] font-normal text-muted">A dispatcher must approve your application before you can respond.</span>
          </Field>
          <Field label="Phone number"><input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+251…" className={inputClass} /></Field>
          <Field label="Credentials or organization reference"><input value={form.credentials} onChange={(e) => setForm({ ...form, credentials: e.target.value })} placeholder="Optional reference" className={inputClass} /></Field>
          <Field label="Email"><input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@example.com" className={inputClass} /></Field>
          <Field label="Password"><input required minLength={8} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 8 characters" className={inputClass} /></Field>
          {error && <p role="alert" className="rounded-lg border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger-text)]">{error}</p>}
          <button type="submit" disabled={loading || agenciesLoading || !form.agencyId || !form.skills.length} className="mt-1 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{loading ? "Please wait…" : "Create account"}</button>
        </form>
        <div className="mt-4 border-t border-border pt-4 text-center text-xs text-muted">
          <button type="button" onClick={() => { setError(""); setStep(1); setAccountType(""); }} className="font-semibold text-accent underline">Back to account type</button>
          <p className="mt-2">Already registered? <Link to="/login" className="font-semibold text-accent underline">Sign in</Link></p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Citizen account" subtitle="Create an account to manage your alerts and contact details.">
      <form onSubmit={registerCitizen} className="space-y-3">
        <Field label="Full name"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="Your name" /></Field>
        <Field label="Email"><input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="you@example.com" /></Field>
        <Field label="Password"><input required minLength={8} type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="At least 8 characters" /></Field>
        {error && <p role="alert" className="text-xs text-alert">{error}</p>}
        <button disabled={loading} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Creating account…" : "Create account"}</button>
        <button type="button" onClick={() => setStep(1)} className="min-h-10 w-full text-xs font-semibold text-accent underline">Back to account type</button>
      </form>
    </AuthShell>
  );
}

function Field({ label, children }) { return <label className="grid gap-1 text-xs font-semibold text-foreground">{label}{children}</label>; }

export function UnauthorizedPage() {
  return (
    <div className="min-h-screen bg-page text-foreground flex items-center justify-center p-6 text-center font-sans">
      <div className="max-w-md bg-surface border border-border p-8 rounded-3xl shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--color-danger-bg)] text-alert border border-[var(--color-danger-border)]">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-black mb-2">Access Restricted</h1>
        <p className="text-muted text-xs mb-6">
          Your account role does not have authorization to view this operations dashboard.
        </p>
        <Link
          to="/"
          className="inline-block rounded-xl bg-surface border border-border px-6 py-2.5 text-xs font-bold hover:bg-border"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
