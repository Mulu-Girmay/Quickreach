import { Link } from "react-router-dom";
import { useEffect } from "react";
import {
  Activity,
  Bell,
  HelpCircle,
  Home,
  Moon,
  Shield,
  Sun,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ReactNode } from "react";
import { useUiStore, type ConnectionState } from "../app/uiStore";
import { Button } from "./ui";

const connectionTones: Record<ConnectionState, string> = {
  sending: "bg-amber-50 text-amber-950",
  queued: "bg-amber-50 text-amber-950",
  sent: "bg-green-50 text-green-950",
  offline: "bg-amber-50 text-amber-950",
  reconnecting: "bg-amber-50 text-amber-950",
  online: "bg-slate-50 text-slate-700",
};

export function ConnectionBanner({ staff = false }: { staff?: boolean }) {
  const { t } = useTranslation();
  const connection = useUiStore((state) => state.connection);
  const setConnection = useUiStore((state) => state.setConnection);
  const labelKey =
    connection === "online" ? "connection.online" : `connection.${connection}`;

  useEffect(() => {
    const handleOnline = () => setConnection("online");
    const handleOffline = () => setConnection("offline");
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [setConnection]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex min-h-9 items-center gap-2 border-y px-4 text-xs ${
        staff
          ? "border-staff-border bg-staff-page text-staff-muted"
          : `border-border ${connectionTones[connection]}`
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 rounded-full ${
          connection === "online" || connection === "sent"
            ? "bg-success"
            : "bg-warning"
        }`}
      />
      <span className="font-semibold">{t(labelKey)}</span>
    </div>
  );
}

export function RestrictionBanner({
  duration,
  appealHref = "/profile",
}: {
  duration: string;
  appealHref?: string;
}) {
  const { t } = useTranslation();
  return (
    <aside
      role="alert"
      className="grid gap-2 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex sm:items-center sm:justify-between"
    >
      <div>
        <p className="font-bold">{t("restriction.title")}</p>
        <p>{t("restriction.duration", { duration })}</p>
        <p>{t("restriction.useSms")}</p>
      </div>
      <Link
        className="min-h-12 inline-flex items-center font-semibold text-accent underline underline-offset-2"
        to={appealHref}
      >
        {t("restriction.appeal")}
      </Link>
    </aside>
  );
}

export type OfficialNumber = {
  label: string;
  phone: string;
};

export function OfficialNumbers({
  title,
  numbers,
}: {
  title: string;
  numbers: OfficialNumber[];
}) {
  return (
    <section aria-label={title} className="grid gap-2">
      <h2 className="text-sm font-bold text-foreground">{title}</h2>
      <div className="grid grid-cols-3 gap-1 sm:gap-2">
        {numbers.map((number) => (
          <a
            key={number.label}
            href={`tel:${number.phone}`}
            className="inline-flex min-h-12 flex-col items-center justify-center rounded-lg border border-border bg-white px-1 text-center text-[11px] font-semibold leading-4 text-foreground sm:flex-row sm:justify-between sm:px-3 sm:text-sm"
          >
            <span>{number.label}</span>
            <span className="font-mono">{number.phone}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

export function PublicShell({
  children,
  numbers = [],
  showEmergencyFooter = true,
}: {
  children: ReactNode;
  numbers?: OfficialNumber[];
  showEmergencyFooter?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen flex-col bg-page text-foreground">
      <a className="skip-link" href="#main-content">
        {t("app.skipToContent")}
      </a>
      <header className="flex min-h-16 items-center justify-between gap-3 border-b border-border px-4 sm:px-6">
        <Link to="/" className="inline-flex min-h-12 items-center gap-2 font-bold">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-alert text-lg text-white">
            *
          </span>
          <span>{t("app.name")}</span>
        </Link>
        <nav aria-label={t("app.menu")} className="flex items-center gap-1">
          <Link
            to="/my-alerts"
            className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-surface"
          >
            <Bell aria-hidden="true" size={16} />
            <span className="hidden sm:inline">My alerts</span>
          </Link>
          <Link
            to="/first-aid"
            className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-surface"
          >
            <Shield aria-hidden="true" size={16} />
            <span className="hidden sm:inline">{t("app.firstAid")}</span>
          </Link>
          <Link
            to="/first-aid"
            className="inline-flex min-h-12 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-accent hover:bg-surface"
          >
            <HelpCircle aria-hidden="true" size={16} />
            <span className="hidden sm:inline">{t("app.help")}</span>
          </Link>
          <Link
            to="/login"
            className="inline-flex min-h-12 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-surface"
          >
            {t("app.signIn")}
          </Link>
        </nav>
      </header>
      <ConnectionBanner />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      {showEmergencyFooter && (
        <footer className="border-t border-border bg-surface px-4 py-3">
          {numbers.length > 0 && (
            <div className="mx-auto max-w-5xl">
              <OfficialNumbers title={t("emergency.officialNumbers")} numbers={numbers} />
            </div>
          )}
          <p className="mx-auto mt-2 max-w-5xl text-xs text-muted">
            <Link to="/privacy" className="underline underline-offset-2">
              {t("app.privacy")}
            </Link>
            <span aria-hidden="true"> · </span>
            <Link to="/terms" className="underline underline-offset-2">
              Terms of use
            </Link>
          </p>
        </footer>
      )}
    </div>
  );
}

export function AccountShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <PublicShell showEmergencyFooter={false}>
      <div className="mx-auto w-full max-w-5xl px-4 py-6 pb-24 sm:px-6">
        {children}
      </div>
      <nav
        aria-label={t("app.menu")}
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-border bg-white sm:hidden"
      >
        <ShellNavLink to="/" icon={<Home size={18} />} label={t("navigation.home")} />
        <ShellNavLink to="/alerts" icon={<Activity size={18} />} label={t("navigation.alerts")} />
        <ShellNavLink to="/profile" icon={<Bell size={18} />} label={t("navigation.profile")} />
      </nav>
    </PublicShell>
  );
}

export function VolunteerShell({ children }: { children: ReactNode }) {
  return <AccountShell>{children}</AccountShell>;
}

export function StaffShell({
  children,
  title,
  agencyName,
}: {
  children: ReactNode;
  title: string;
  agencyName?: string;
}) {
  const { t } = useTranslation();
  const staffTheme = useUiStore((state) => state.staffTheme);
  const toggleStaffTheme = useUiStore((state) => state.toggleStaffTheme);
  const soundEnabled = useUiStore((state) => state.soundEnabled);
  const toggleSound = useUiStore((state) => state.toggleSound);

  return (
    <div
      data-theme={staffTheme ? "staff" : "light"}
      className={`min-h-screen ${
        staffTheme
          ? "bg-staff-page text-staff-foreground"
          : "bg-page text-foreground"
      }`}
    >
      <a className="skip-link" href="#staff-content">
        {t("app.skipToContent")}
      </a>
      <div className="flex min-h-screen flex-col lg:flex-row">
        <aside
          className={`border-b p-3 lg:w-60 lg:border-b-0 lg:border-r ${
            staffTheme
              ? "border-staff-border bg-staff-surface"
              : "border-border bg-surface"
          }`}
        >
          <Link to="/dashboard" className="flex min-h-12 items-center gap-2 px-2 font-bold">
            <Shield aria-hidden="true" size={20} />
            {t("app.name")}
          </Link>
          <nav aria-label={t("navigation.staff")} className="mt-3 flex gap-2 overflow-x-auto lg:grid">
            <ShellNavLink to="/dashboard" label={t("navigation.dashboard")} />
            <ShellNavLink to="/incidents" label={t("navigation.incidents")} />
            <ShellNavLink to="/volunteers" label={t("navigation.volunteers")} />
            <ShellNavLink to="/hospitals" label={t("navigation.facilities")} />
            <ShellNavLink to="/analytics" label={t("navigation.analytics")} />
          </nav>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className={`flex min-h-16 flex-wrap items-center justify-between gap-3 border-b px-4 py-2 sm:px-6 ${
              staffTheme ? "border-staff-border" : "border-border"
            }`}
          >
            <div>
              <h1 className="text-lg font-bold">{title}</h1>
              {agencyName && (
                <p className={staffTheme ? "text-sm text-staff-muted" : "text-sm text-muted"}>
                  {agencyName}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                aria-label={t("app.soundToggle")}
                aria-pressed={soundEnabled}
                onClick={toggleSound}
                className={
                  staffTheme
                    ? "border-staff-border bg-staff-page text-staff-foreground hover:bg-staff-surface"
                    : ""
                }
              >
                {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </Button>
              <Button
                variant="ghost"
                aria-label={t("app.themeToggle")}
                aria-pressed={staffTheme}
                onClick={toggleStaffTheme}
                className={
                  staffTheme
                    ? "border-staff-border bg-staff-page text-staff-foreground hover:bg-staff-surface"
                    : ""
                }
              >
                {staffTheme ? <Sun size={18} /> : <Moon size={18} />}
              </Button>
            </div>
          </header>
          <ConnectionBanner staff />
          <main id="staff-content" className="flex-1 p-4 sm:p-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

function ShellNavLink({
  to,
  label,
  icon,
}: {
  to: string;
  label: string;
  icon?: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-12 min-w-fit items-center gap-2 rounded-lg px-3 text-sm font-semibold text-inherit hover:bg-slate-100/10 focus-visible:outline-offset-[-3px]"
    >
      {icon}
      <span>{label}</span>
    </Link>
  );
}
