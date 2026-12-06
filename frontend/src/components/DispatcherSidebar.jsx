import React from "react";
import { BarChart3, Hospital, LayoutDashboard, ListChecks, Users } from "lucide-react";
import { AppSidebar } from "./AppSidebar";

export function DispatcherSidebar() {
  return <AppSidebar roleLabel="Operations" items={[
    { label: "Dashboard", icon: LayoutDashboard, to: "/dashboard" },
    { label: "Incidents", icon: ListChecks, to: "/incidents" },
    { label: "Manage Volunteers", icon: Users, to: "/volunteers" },
    { label: "Manage Hospitals", icon: Hospital, to: "/hospitals" },
    { label: "Analytics", icon: BarChart3, to: "/analytics" },
  ]} />;
}
