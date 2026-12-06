import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../components/AuthProvider";
import { Spinner } from "../design/ui";

export function RoleGuard({
  roles,
  children,
}: {
  roles: string[];
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { loading, user, role } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-page text-foreground">
        <Spinner label={t("app.loading")} />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  const roleAliases: Record<string, string[]> = {
    admin: ["super_admin"],
    super_admin: ["admin"],
  };
  const acceptedRoles = new Set([role, ...(roleAliases[role] ?? [])]);
  if (roles.length > 0 && !roles.some((allowedRole) => acceptedRoles.has(allowedRole))) {
    return <Navigate to="/unauthorized" replace />;
  }
  return children;
}
