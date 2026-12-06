import { Link } from "react-router-dom";
import { PublicShell } from "./shells";

const sections = [
  ["service", "1. About QuickReach", "QuickReach helps people send emergency alerts and helps authorized dispatchers and volunteers coordinate responses. Available features can vary by the organization operating the service."],
  ["emergencies", "2. For emergencies", "QuickReach is an additional way to contact a response team. It does not replace calling the official emergency number in your area. If you are in immediate danger, use the official emergency service when you can. A submitted alert does not guarantee that a responder will be available or arrive within a particular time."],
  ["information", "3. Information you provide", "Provide information that is accurate to the best of your knowledge. If GPS is unavailable or inaccurate, add a landmark or other location detail. You can submit a public alert without creating an account."],
  ["responders", "4. Volunteer responders", "Volunteer responders must follow the in-app safety checklist, use their judgment, and avoid entering unsafe scenes. Volunteers should follow dispatcher instructions and contact official services when a situation requires them."],
  ["accounts", "5. Accounts and access", "Keep account credentials private. Authorized staff accounts are assigned by an administrator. Access may be limited or suspended when needed to protect people, response operations, or the service."],
  ["use", "6. Acceptable use", "Do not knowingly submit false alerts, interfere with response operations, impersonate another person, or misuse personal information shown to you through your role. Emergency resources should be used responsibly."],
  ["availability", "7. Service availability", "Connectivity, device permissions, and third-party networks can affect delivery. If an alert is queued while offline, the page will show that state. Use an official call or SMS route if you need immediate help and the service is unavailable."],
  ["updates", "8. Updates", "The organization operating this deployment may update these terms as the service changes. The current page will show its latest update date."],
];

export default function TermsPage() {
  return (
    <PublicShell showEmergencyFooter={false}>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
        <header className="mb-6 max-w-3xl">
          <p className="text-xs font-semibold text-accent">QuickReach · Last updated December 6, 2026</p>
          <h1 className="mt-2 text-3xl font-bold">Terms of use</h1>
          <p className="mt-2 text-sm leading-6 text-muted">Guidance for using QuickReach alerting and responder coordination features.</p>
          <nav aria-label="Privacy and terms pages" className="mt-4 flex gap-2"><Link to="/privacy" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Privacy</Link><a href="#terms" className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white">Terms of use</a></nav>
        </header>
        <div className="grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)]">
          <aside className="h-fit rounded-xl border border-border bg-surface p-3 lg:sticky lg:top-4"><p className="mb-2 text-xs font-bold">On this page</p><nav aria-label="Terms sections" className="grid gap-1">{sections.map(([id, title]) => <a key={id} href={`#${id}`} className="rounded-md px-2 py-1.5 text-xs text-muted hover:bg-surface hover:text-foreground">{title}</a>)}</nav></aside>
          <article id="terms" className="min-w-0 rounded-xl border border-border bg-page p-5 sm:p-7">
            <div className="mb-6 rounded-lg border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-4 text-sm leading-6 text-[var(--color-warning-text)]"><b>Important:</b> For life-threatening situations, call the official emergency number for your area. QuickReach cannot guarantee a response time or service availability.</div>
            <div className="space-y-6">{sections.map(([id, title, body]) => <section key={id} id={id} className="scroll-mt-6"><h2 className="text-base font-bold">{title}</h2><p className="mt-2 text-sm leading-6 text-muted">{body}</p></section>)}</div>
            <p className="mt-8 border-t border-border pt-4 text-xs text-muted">These terms are product guidance and should be reviewed and approved by the organization operating this deployment before launch.</p>
            <Link to="/" className="mt-4 inline-flex min-h-11 items-center font-semibold text-accent underline">Return to QuickReach</Link>
          </article>
        </div>
      </div>
    </PublicShell>
  );
}
