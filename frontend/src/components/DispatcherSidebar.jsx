import React from "react";
import { BarChart3, Hospital, LayoutDashboard, ListChecks, Users } from "lucide-react";
import { AppSidebar } from "./AppSidebar";

export function DispatcherSidebar() {
  return <AppSidebar roleLabel="Agency" items={[
    { label: "Overview", icon: LayoutDashboard, to: "/dashboard" },
    { label: "Incident queue", icon: ListChecks, to: "/incidents" },
    { label: "Volunteer approvals", icon: Users, to: "/volunteers" },
    { label: "Facilities & beds", icon: Hospital, to: "/hospitals" },
    { label: "Agency analytics", icon: BarChart3, to: "/analytics" },
  ]} />;
}
