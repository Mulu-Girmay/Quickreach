import { Link } from "react-router-dom";
import { PublicShell } from "./shells";

const sections = [
  { id: "data", title: "1. Data we collect", body: "QuickReach may process account details such as your name, email address, phone number, responder skills, and account status. When you send an emergency alert, the alert category, answers you provide, optional landmark, and available device location can be sent to the assigned response team." },
  { id: "location", title: "2. Location data", body: "Location is used to route an alert, show responders where help is needed, and share responder progress while a volunteer is on an accepted mission. You can send an alert without GPS and provide a landmark instead. Location access can be controlled in your device or browser settings." },
  { id: "use", title: "3. How information is used", body: "Information supports incident dispatch, safety checks, responder coordination, account verification, abuse prevention, facility recommendations, and service analytics. Analytics may group incident locations into broader areas for operational review." },
  { id: "sharing", title: "4. When information is shared", body: "Incident details and location are shared with the response staff handling the incident. Contact details are made available to responders only where the service flow requires them. QuickReach does not publish a public directory of incident reporters." },
  { id: "security", title: "5. Account and service security", body: "QuickReach uses role-based access controls and records administrative changes for review. Keep your password private and sign out on shared devices. No online service can promise absolute security." },
  { id: "retention", title: "6. Storage and retention", body: "Incident, account, and operational records may be retained to coordinate responses, maintain safety records, prevent abuse, and meet applicable obligations. The exact retention schedule should be confirmed with the organization operating this deployment." },
  { id: "choices", title: "7. Your choices", body: "You can decline optional location permission, use a landmark, update account details where those controls are available, or contact the organization operating QuickReach with questions about your information." },
];

export default function PrivacyPage() {
  return (
    <PublicShell showEmergencyFooter={false}>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
        <header className="mb-6 max-w-3xl">
          <p className="text-xs font-semibold text-accent">QuickReach · Last updated December 6, 2026</p>
          <h1 className="mt-2 text-3xl font-bold">Privacy and terms</h1>
          <p className="mt-2 text-sm leading-6 text-muted">A plain-language overview of how QuickReach supports emergency alerts and response coordination.</p>
          <nav aria-label="Privacy and terms pages" className="mt-4 flex gap-2">
            <a href="#privacy" className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white">Privacy</a>
            <Link to="/terms" className="rounded-lg border border-border px-3 py-2 text-xs font-semibold">Terms of use</Link>
          </nav>
        </header>
        <div className="grid gap-6 lg:grid-cols-[210px_minmax(0,1fr)]">
          <aside className="h-fit rounded-xl border border-border bg-surface p-3 lg:sticky lg:top-4">
            <p className="mb-2 text-xs font-bold">On this page</p>
            <nav aria-label="Privacy sections" className="grid gap-1">{sections.map((section) => <a key={section.id} href={`#${section.id}`} className="rounded-md px-2 py-1.5 text-xs text-muted hover:bg-surface hover:text-foreground">{section.title}</a>)}</nav>
          </aside>
          <article id="privacy" className="min-w-0 rounded-xl border border-border bg-page p-5 sm:p-7">
            <section className="mb-6 rounded-lg border border-[var(--color-info-border)] bg-[var(--color-info-bg)] p-4 text-sm leading-6 text-[var(--color-info-text)]">
              <h2 className="font-bold">Plain-language summary</h2>
              <p className="mt-1">QuickReach uses the details you provide to get help to the right place, coordinate responders, and protect the service from misuse. Emergency alerts do not require an account. GPS is optional; a landmark can be used instead.</p>
            </section>
            <div className="space-y-6">{sections.map((section) => <section key={section.id} id={section.id} className="scroll-mt-6"><h2 className="text-base font-bold">{section.title}</h2><p className="mt-2 text-sm leading-6 text-muted">{section.body}</p></section>)}</div>
            <p className="mt-8 border-t border-border pt-4 text-xs text-muted">This page provides product information. The organization operating your QuickReach deployment should review and approve its privacy policy before public launch.</p>
          </article>
        </div>
      </div>
    </PublicShell>
  );
}
