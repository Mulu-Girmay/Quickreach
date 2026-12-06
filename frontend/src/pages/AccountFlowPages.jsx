import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CircleCheck, MailCheck, ShieldCheck } from "lucide-react";
import { PublicShell } from "../design/shells";
import { apiFetch } from "../lib/api";

function FormPage({ children }) {
  return <PublicShell showEmergencyFooter={false} showHeader={false}><div className="flex min-h-[calc(100dvh-104px)] items-center justify-center px-4 py-8"><section className="w-full max-w-[420px] rounded-xl border border-border bg-page p-5 shadow-sm sm:p-7">{children}</section></div><footer className="border-t border-border px-4 py-3 text-center text-xs text-muted">QuickReach Emergency Response · <Link to="/privacy" className="underline">Privacy</Link> · <Link to="/terms" className="underline">Terms</Link></footer></PublicShell>;
}

function PageHeading({ title, subtitle, icon: Icon = MailCheck }) {
  return <><div className="mb-4 grid h-11 w-11 place-items-center rounded-full bg-[var(--color-icon-ok-bg)] text-[var(--color-icon-ok-text)]"><Icon size={21} /></div><h1 className="text-xl font-bold text-foreground">{title}</h1><p className="mb-5 mt-1 text-sm text-muted">{subtitle}</p></>;
}

function TextInput({ label, ...props }) {
  return <label className="grid gap-1 text-xs font-semibold text-foreground">{label}<input {...props} className="min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent" /></label>;
}

function Notice({ children, error = false }) {
  return <p role={error ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-xs ${error ? "border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]" : "border-[var(--color-ok-border)] bg-[var(--color-ok-bg)] text-[var(--color-ok-text)]"}`}>{children}</p>;
}

export function VerifyEmailPage() {
  const location = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(location.state?.email || "");
  const [status, setStatus] = useState(params.get("token") ? "checking" : "pending");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const token = params.get("token");
    if (!token) return undefined;
    let active = true;
    apiFetch("/api/auth/verify-email", { method: "POST", auth: false, body: { token } })
      .then(() => { if (active) setStatus("verified"); })
      .catch((verifyError) => { if (active) { setStatus("invalid"); setError(verifyError.message || "This verification link is invalid or expired."); } });
    return () => { active = false; };
  }, [params]);

  const resend = async (event) => {
    event.preventDefault();
    if (!email.trim()) return;
    setResending(true); setError(""); setMessage("");
    try { const result = await apiFetch("/api/auth/resend-verification", { method: "POST", auth: false, body: { email } }); setMessage(result.message || "If this email needs verification, we sent a new link."); }
    catch { setMessage("If this email needs verification, we sent a new link."); }
    finally { setResending(false); }
  };

  return <FormPage><PageHeading icon={status === "verified" ? CircleCheck : MailCheck} title={status === "verified" ? "Email verified" : status === "checking" ? "Checking your email" : "Check your email"} subtitle={status === "verified" ? "Your email address is verified. You can continue to sign in." : "We sent a verification link to your email address. Open it to finish setting up your account."} />{status === "checking" && <p role="status" className="text-sm text-muted">Verifying your link…</p>}{status === "verified" && <Link to="/login" className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Continue to sign in</Link>}{status !== "verified" && status !== "checking" && <form onSubmit={resend} className="space-y-3"><TextInput label="Email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />{error && <Notice error>{error}</Notice>}{message && <Notice>{message}</Notice>}<button disabled={resending || !email.trim()} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{resending ? "Sending…" : "Resend verification email"}</button></form>}<p className="mt-4 text-center text-xs text-muted">Wrong email? <Link to="/signup" className="font-semibold text-accent underline">Create another account</Link></p></FormPage>;
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event) => { event.preventDefault(); setLoading(true); setError(""); try { await apiFetch("/api/auth/forgot-password", { method: "POST", auth: false, body: { email } }); setSent(true); } catch { setSent(true); } finally { setLoading(false); } };
  return <FormPage><PageHeading icon={ShieldCheck} title={sent ? "Check your email" : "Forgot password"} subtitle={sent ? "If an account exists for this address, we sent a password reset link." : "Enter the email address associated with your account."} />{sent ? <><Notice>If an account exists for {email}, a reset link is on its way.</Notice><Link to="/login" className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-border text-sm font-semibold text-accent">Back to sign in</Link></> : <form onSubmit={submit} className="space-y-3"><TextInput label="Email" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />{error && <Notice error>{error}</Notice>}<button disabled={loading} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Sending…" : "Send reset link"}</button><p className="text-center text-xs text-muted"><Link to="/login" className="text-accent underline">Back to sign in</Link></p></form>}</FormPage>;
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [loading, setLoading] = useState(false);
  const submit = async (event) => { event.preventDefault(); setError(""); if (!params.get("token")) { setError("This reset link is missing or expired. Request a new one."); return; } if (password !== confirm) { setError("Passwords do not match."); return; } setLoading(true); try { await apiFetch("/api/auth/reset-password", { method: "POST", auth: false, body: { token: params.get("token"), password } }); setComplete(true); } catch (resetError) { setError(resetError.message || "This reset link has expired. Request a new one."); } finally { setLoading(false); } };
  return <FormPage><PageHeading icon={ShieldCheck} title={complete ? "Password updated" : "Set new password"} subtitle={complete ? "Your password has been changed. Sign in with your new password." : "Choose a new password for your QuickReach account."} />{complete ? <Link to="/login" className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">Continue to sign in</Link> : <form onSubmit={submit} className="space-y-3"><TextInput label="New password" type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" /><TextInput label="Confirm password" type="password" minLength={8} required value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Re-enter your password" />{error && <Notice error>{error}</Notice>}<button disabled={loading} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Updating…" : "Update password"}</button><p className="text-center text-xs text-muted"><Link to="/forgot-password" className="text-accent underline">Get a new reset link</Link></p></form>}</FormPage>;
}

export function ActivateInvitationPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [activated, setActivated] = useState(false);
  useEffect(() => {
    const token = params.get("token");
    if (!token) { setError("This invitation link is missing or expired. Contact your administrator for a new invitation."); return; }
    apiFetch(`/api/auth/invite-preview?token=${encodeURIComponent(token)}`, { auth: false })
      .then((payload) => setInvite(payload.invite))
      .catch((previewError) => setError(previewError.message || "This invitation has expired. Contact your administrator."));
  }, [params]);
  const submit = async (event) => { event.preventDefault(); setError(""); if (!params.get("token")) { setError("This invitation link is missing or expired. Contact your administrator for a new invitation."); return; } if (password !== confirm) { setError("Passwords do not match."); return; } setLoading(true); try { await apiFetch("/api/auth/activate", { method: "POST", auth: false, body: { token: params.get("token"), password } }); setActivated(true); } catch (activationError) { setError(activationError.message || "This invitation has expired. Contact your administrator."); } finally { setLoading(false); } };
  return <FormPage><PageHeading icon={ShieldCheck} title={activated ? "Account activated" : "Activate staff account"} subtitle={activated ? "Your staff account is ready. Sign in to continue." : "Set a password to accept your QuickReach staff invitation."} />{activated ? <button type="button" onClick={() => navigate("/login")} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white">Continue to sign in</button> : <form onSubmit={submit} className="space-y-3"><div className="rounded-lg border border-border bg-surface p-3 text-xs text-muted">This secure invitation link is for a staff account. Your administrator can resend it if it has expired.</div>{invite && <div className="grid gap-2 rounded-lg border border-border p-3 text-xs"><ReadOnly label="Name" value={invite.name} /><ReadOnly label="Work email" value={invite.email} /><ReadOnly label="Role" value={invite.role} /><ReadOnly label="Agency" value={invite.agency_name} /></div>}{error && <Notice error>{error}</Notice>}<TextInput label="New password" type="password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" /><TextInput label="Confirm password" type="password" minLength={8} required value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Re-enter your password" /><button disabled={loading || !invite} className="min-h-11 w-full rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Activating…" : "Activate account"}</button></form>}</FormPage>;
}

function ReadOnly({ label, value }) { return <p><span className="block text-[10px] text-muted">{label}</span><span className="font-semibold capitalize">{value}</span></p>; }
