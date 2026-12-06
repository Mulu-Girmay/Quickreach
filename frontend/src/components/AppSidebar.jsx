import React from "react";
import { LogOut, Shield } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./AuthProvider";
import { cn } from "../lib/utils";

const roleHome = {
  volunteer: "/login",
  dispatcher: "/login",
  super_admin: "/login",
  admin: "/login",
};

/** Shared role-aware navigation for volunteer, dispatcher and admin workspaces. */
export function AppSidebar({
  items = [],
  roleLabel,
  mobile = "top",
  tone = "dark",
  brand = "QuickReach",
  hideMobileOn = [],
}) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const light = tone === "light";

  const links = items.map((item) => {
    const Icon = item.icon || Shield;
    const active = location.pathname === item.to || item.activeOn?.includes(location.pathname);
    return (
      <button
        key={item.to}
        type="button"
        onClick={() => navigate(item.to)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex min-h-10 min-w-0 items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium transition-colors",
          mobile === "bottom" ? "flex-col justify-center gap-0.5 px-1 text-[10px]" : "",
          active
            ? "bg-blue-700 text-white"
            : light
              ? "text-foreground hover:bg-surface"
              : "text-muted hover:bg-surface hover:text-foreground",
          item.className,
        )}
      >
        <Icon size={16} className="shrink-0" />
        <span className={mobile === "bottom" ? "" : "truncate"}>{item.label}</span>
      </button>
    );
  });

  return (
    <>
      <aside className={cn(
        "relative z-20 flex w-full shrink-0 flex-col p-3 md:sticky md:top-0 md:h-screen md:w-60 md:border-r",
        light ? "border-border bg-surface text-foreground" : "border-border bg-surface text-foreground",
        mobile === "bottom" ? "hidden md:flex" : "",
      )}>
        <button type="button" onClick={() => navigate(items[0]?.to || "/")} className="hidden min-h-10 items-center gap-2 border-b border-current/10 px-2 pb-3 text-left font-bold md:flex">
          <span className="grid h-6 w-6 place-items-center rounded-md bg-red-700 text-sm text-white">✱</span>{brand}
        </button>
        <nav aria-label={`${roleLabel || "App"} navigation`} className="hidden gap-1 py-3 md:grid">{links}</nav>
        {user && <div className={cn("mb-2 mt-auto hidden truncate rounded-lg p-2 text-[10px] md:block", "bg-border text-foreground")}>
          <p className="truncate font-semibold">{user.name || user.email}</p>
          <p className="truncate opacity-70">{roleLabel || user.role}</p>
        </div>}
        <button type="button" onClick={async () => { await signOut(); navigate(roleHome[user?.role] || "/login"); }} className={cn("hidden min-h-9 items-center justify-center gap-2 rounded-lg px-2 text-xs md:flex", "text-muted hover:bg-surface hover:text-foreground")}>
          <LogOut size={15} /> Sign out
        </button>
      </aside>
      {mobile === "bottom" && !hideMobileOn.includes(location.pathname) && <nav aria-label={`${roleLabel || "App"} mobile navigation`} className="fixed inset-x-0 bottom-0 z-[900] grid h-14 grid-cols-3 border-t border-border bg-page text-foreground md:hidden">{links}</nav>}
      {mobile === "top" && <nav aria-label={`${roleLabel || "App"} mobile navigation`} className={cn("grid grid-flow-col auto-cols-max gap-1 overflow-x-auto border-b border-border bg-surface p-2 md:hidden")}>{links}</nav>}
    </>
  );
}
