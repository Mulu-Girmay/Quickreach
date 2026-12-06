import React, { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { HeartHandshake, ShieldCheck } from "lucide-react";
import { useAuth } from "../components/AuthProvider";
import { PublicShell } from "../design/shells";
import { apiFetch } from "../lib/api";

export const VolunteerLoginPage = () => {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const initialSignUp = searchParams.get("signup") === "true" || searchParams.get("mode") === "signup";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [credentials, setCredentials] = useState("");
  const [skills, setSkills] = useState([]);
  const [agencyId, setAgencyId] = useState("");
  const [agencies, setAgencies] = useState([]);
  const [agenciesLoading, setAgenciesLoading] = useState(true);
  const [isSignUp, setIsSignUp] = useState(initialSignUp);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { signIn, signUp } = useAuth();

  useEffect(() => {
    if (!isSignUp) return undefined;
    let active = true;
    apiFetch("/api/agencies/public-options", { auth: false })
      .then((payload) => { if (active) setAgencies(payload.agencies || []); })
      .catch((loadError) => { if (active) setError(loadError.message || "Agencies could not be loaded."); })
      .finally(() => { if (active) setAgenciesLoading(false); });
    return () => { active = false; };
  }, [isSignUp]);

  const selectedAgency = agencies.find((agency) => String(agency._id) === agencyId);
  const agencySkill = selectedAgency?.type === "health" ? "health" : selectedAgency?.type === "fire" ? "fire_safety" : null;

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    if (isSignUp && !name.trim()) { setError("Enter your full name."); return; }
    if (isSignUp && !skills.length) { setError("Select at least one responder skill."); return; }
    if (isSignUp && !agencyId) { setError("Choose the agency you are applying to."); return; }
    setLoading(true);
    try {
      if (isSignUp) {
        await signUp({ email, password, name: name.trim(), phone: phone.trim(), skills, credentials: credentials.split(",").map((item) => item.trim()).filter(Boolean), agency_id: agencyId });
        navigate("/verify-email", { state: { email } });
      } else {
        await signIn(email, password);
        navigate("/volunteer");
      }
    } catch (authError) { setError(authError.message || "We could not complete your request."); }
    finally { setLoading(false); }
  };

  return <PublicShell showEmergencyFooter={false} showHeader={false}><div className="flex min-h-[calc(100dvh-104px)] items-center justify-center px-4 py-8"><section className="w-full max-w-[440px] rounded-xl border border-border bg-page p-5 shadow-sm sm:p-7">
    <div className="mb-4 flex items-center gap-2 text-accent"><HeartHandshake size={20} /><span className="text-xs font-semibold">Volunteer responder</span></div>
    <h1 className="text-xl font-bold">{isSignUp ? "Create responder account" : "Volunteer sign in"}</h1>
    <p className="mb-5 mt-1 text-sm text-muted">{isSignUp ? "Apply to join your local response network." : "Sign in to manage availability and respond to alerts."}</p>
    <form onSubmit={submit} className="space-y-3">
      {isSignUp && <><Field label="Full name"><input required value={name} onChange={(event) => setName(event.target.value)} placeholder="Your full name" className={inputClass} /></Field>
        <Field label="Agency"><select required value={agencyId} onChange={(event) => { const next = agencies.find((agency) => agency._id === event.target.value); setAgencyId(event.target.value); setSkills(next ? [next.type === "health" ? "health" : "fire_safety"] : []); }} disabled={agenciesLoading || !agencies.length} className={inputClass}><option value="">{agenciesLoading ? "Loading agencies…" : agencies.length ? "Choose an agency" : "No active agencies available"}</option>{agencies.map((agency) => <option value={agency._id} key={agency._id}>{agency.name} · {agency.type.replaceAll("_", " ")}</option>)}</select><span className="text-[11px] font-normal text-muted">Your application will be reviewed by the selected agency.</span></Field>
        <Field label="Responder skill"><div className="mt-1 grid gap-2 sm:grid-cols-2">{agencySkill ? <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-xs"><input type="checkbox" checked={skills.includes(agencySkill)} onChange={(event) => setSkills(event.target.checked ? [agencySkill] : [])} className="h-4 w-4 accent-accent" />{agencySkill === "health" ? "Health / first aid" : "Fire safety"}</label> : <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs font-normal text-muted">Choose an agency to see its responder skill.</p>}</div><span className="text-[11px] font-normal text-muted">A dispatcher must approve your application before you can respond.</span></Field>
        <Field label="Phone number"><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+251…" className={inputClass} /></Field>
        <Field label="Credentials or organization reference"><input value={credentials} onChange={(event) => setCredentials(event.target.value)} placeholder="Optional reference" className={inputClass} /></Field></>}
      <Field label="Email"><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" className={inputClass} /></Field>
      <Field label="Password"><input required minLength={8} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" className={inputClass} /></Field>
      {!isSignUp && <div className="flex justify-end"><Link to="/forgot-password" className="text-xs font-semibold text-accent underline">Forgot password?</Link></div>}
      {error && <p role="alert" className="rounded-lg border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] px-3 py-2 text-xs text-[var(--color-danger-text)]">{error}</p>}
      <button type="submit" disabled={loading || (isSignUp && (agenciesLoading || !agencyId || !skills.length))} className="mt-1 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50">{isSignUp && <ShieldCheck size={16} />}{loading ? "Please wait…" : isSignUp ? "Create account" : "Sign in"}</button>
    </form>
    <div className="mt-4 border-t border-border pt-4 text-center text-xs text-muted"><button type="button" onClick={() => { setError(""); setIsSignUp((value) => !value); }} className="font-semibold text-accent underline">{isSignUp ? "Already registered? Sign in" : "New responder? Create an account"}</button><p className="mt-3"><Link to="/signup" className="underline">Choose another account type</Link></p></div>
  </section></div><footer className="border-t border-border px-4 py-3 text-center text-xs text-muted">QuickReach Emergency Response · <Link to="/privacy" className="underline">Privacy</Link> · <Link to="/terms" className="underline">Terms</Link></footer></PublicShell>;
};

const inputClass = "min-h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted focus:border-accent";
function Field({ label, children }) { return <label className="grid gap-1 text-xs font-semibold text-foreground">{label}{children}</label>; }
