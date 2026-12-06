import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../components/AuthProvider";
import { ShieldAlert, HeartHandshake, Shield, AlertTriangle } from "lucide-react";
import { PublicShell } from "../design/shells";

function AuthShell({ title, subtitle, children }) {
  return (
    <PublicShell showEmergencyFooter={false}>
      <div className="flex min-h-[calc(100dvh-104px)] items-center justify-center px-4 py-8">
        <section className="w-full max-w-[420px] rounded-xl border border-border bg-white p-5 shadow-sm sm:p-7">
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
    const { error: authError, data } = await signIn(email, password);
    setLoading(false);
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
            className="min-h-11 w-full rounded-lg border border-border bg-white px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent"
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
            className="min-h-11 w-full rounded-lg border border-border bg-white px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent"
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
          <Link
            to="/volunteer-login"
            className="block font-medium text-muted transition-colors hover:text-foreground"
          >
            Volunteer first responder? <span className="font-bold text-accent underline">Join or sign in</span>
          </Link>
          <Link
            to="/dispatcher-login"
            className="block text-muted transition-colors hover:text-foreground"
          >
            Dispatcher Operations Portal
          </Link>
          <div className="pt-2">
            <Link
              to="/panic"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-alert/30 bg-red-50 px-3.5 py-2 text-xs font-semibold text-alert transition-colors hover:bg-red-100"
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
  const [accountType, setAccountType] = useState("");
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const continueRegistration = () => {
    if (!accountType) return;
    if (accountType === "volunteer") {
      navigate("/volunteer-login?signup=true");
      return;
    }
    setStep(2);
  };

  const registerCitizen = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await signUp({ email: form.email, password: form.password, name: form.name, account_type: "citizen" });
      navigate("/verify-email", { state: { email: form.email } });
    } catch (registrationError) {
      setError(registrationError.message || "Your account could not be created.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title={step === 1 ? "Create account" : "Citizen account"}
      subtitle={step === 1 ? "Choose the account type that fits you." : "Create an account to manage your alerts and contact details."}
    >
      {step === 1 ? <div className="space-y-3">
        {[{ id: "citizen", icon: AlertTriangle, title: "Citizen", detail: "Manage alerts and your account details." }, { id: "volunteer", icon: HeartHandshake, title: "First responder", detail: "Apply to respond to nearby emergencies." }].map((option) => <button type="button" key={option.id} onClick={() => setAccountType(option.id)} aria-pressed={accountType === option.id} className={`flex min-h-16 w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors ${accountType === option.id ? "border-accent bg-blue-50" : "border-border hover:bg-surface"}`}><option.icon size={20} className={accountType === option.id ? "text-accent" : "text-muted"} /><span className="flex-1"><b className="block text-sm">{option.title}</b><span className="text-xs text-muted">{option.detail}</span></span><span className="text-lg text-accent">›</span></button>)}
        <button type="button" onClick={continueRegistration} disabled={!accountType} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">Continue</button>
        <p className="pt-2 text-center text-xs text-muted">Already have an account? <Link className="font-semibold text-accent underline" to="/login">Sign in</Link></p>
      </div> : <form onSubmit={registerCitizen} className="space-y-3">
        <Field label="Full name"><input required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="Your name" /></Field>
        <Field label="Email"><input required type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="you@example.com" /></Field>
        <Field label="Password"><input required minLength={8} type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="min-h-11 w-full rounded-lg border border-border px-3 text-sm" placeholder="At least 8 characters" /></Field>
        {error && <p role="alert" className="text-xs text-alert">{error}</p>}
        <button disabled={loading} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Creating account…" : "Create account"}</button>
        <button type="button" onClick={() => setStep(1)} className="min-h-10 w-full text-xs font-semibold text-accent underline">Back to account type</button>
      </form>}
    </AuthShell>
  );
}

function Field({ label, children }) { return <label className="grid gap-1 text-xs font-semibold text-foreground">{label}{children}</label>; }

export function UnauthorizedPage() {
  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6 text-center font-sans">
      <div className="max-w-md bg-slate-900 border border-white/10 p-8 rounded-3xl shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-600/20 text-red-500 border border-red-500/30">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-black mb-2 text-white">Access Restricted</h1>
        <p className="text-slate-400 text-xs mb-6">
          Your account role does not have authorization to view this operations dashboard.
        </p>
        <Link
          to="/"
          className="inline-block rounded-xl bg-slate-800 px-6 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
