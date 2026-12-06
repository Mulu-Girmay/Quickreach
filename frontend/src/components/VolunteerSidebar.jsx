import React from "react";
import { Home, History, UserRound } from "lucide-react";
import { AppSidebar } from "./AppSidebar";

export function VolunteerSidebar() {
  return <AppSidebar roleLabel="Volunteer" tone="light" mobile="bottom" hideMobileOn={["/active", "/volunteer/active"]} items={[
    { label: "Home", icon: Home, to: "/volunteer" },
    { label: "History", icon: History, to: "/volunteer/history" },
    { label: "Profile", icon: UserRound, to: "/volunteer/profile" },
  ]} />;
}
