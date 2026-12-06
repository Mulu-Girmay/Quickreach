import { Activity, Ambulance, BarChart3, Building2, FileClock, LayoutDashboard, Moon, Settings, Shield, Sun, UserRoundCog, Users } from "lucide-react";
import { AppSidebar } from "./AppSidebar";
import { ConnectionBanner } from "../design/shells";
import { useAuth } from "./AuthProvider";
import { useUiStore } from "../app/uiStore";

const dispatcherItems = [
  { label: "Overview", icon: LayoutDashboard, to: "/dashboard" },
  { label: "Incidents", icon: Activity, to: "/incidents" },
  { label: "Volunteers", icon: Users, to: "/volunteers" },
  { label: "Facilities", icon: Building2, to: "/hospitals" },
  { label: "Analytics", icon: BarChart3, to: "/analytics" },
];
const volunteerItems = [
  { label: "My response", icon: Ambulance, to: "/volunteer" },
  { label: "History", icon: Activity, to: "/volunteer/history" },
  { label: "Profile", icon: Users, to: "/volunteer/profile" },
];
const adminItems = [
  { label: "Overview", icon: LayoutDashboard, to: "/admin" },
  { label: "Agencies", icon: Building2, to: "/admin/agencies" },
  { label: "Staff accounts", icon: UserRoundCog, to: "/admin/staff" },
  { label: "Restrictions", icon: Shield, to: "/admin/restrictions" },
  { label: "Analytics", icon: BarChart3, to: "/admin/analytics" },
  { label: "Audit log", icon: FileClock, to: "/admin/audit" },
  { label: "Settings", icon: Settings, to: "/admin/settings" },
];

export function WorkspaceLayout({ children }) {
  const { role, user } = useAuth();
  const darkMode = useUiStore((state) => state.darkMode);
  const toggleDarkMode = useUiStore((state) => state.toggleDarkMode);
  const volunteer = role === "volunteer";
  const superAdmin = ["super_admin", "admin"].includes(role);
  const roleLabel = superAdmin ? "Super admin" : volunteer ? "Volunteer" : "Dispatcher";
  const items = superAdmin ? adminItems : volunteer ? volunteerItems : dispatcherItems;
  return (
    <div data-theme={darkMode ? "dark" : undefined} className="flex min-h-screen bg-page font-sans text-foreground">
      <AppSidebar roleLabel={roleLabel} items={items} tone="light" mobile="top" />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-border bg-page px-4 sm:px-6">
          <div><h1 className="text-lg font-bold">{roleLabel}</h1>{user?.agency_name && !volunteer && !superAdmin && <p className="text-sm text-muted">{user.agency_name}</p>}</div>
          <div className="flex items-center gap-3">
            <button
              onClick={toggleDarkMode}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted hover:bg-surface transition-colors"
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <p className="hidden text-sm text-muted sm:block">{user?.name || user?.email}</p>
          </div>
        </header>
        <ConnectionBanner />
        <main id="workspace-content" className="min-w-0 flex-1 bg-page p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
