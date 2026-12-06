import { useTranslation } from "react-i18next";
import { PublicShell } from "./shells";

export default function PrivacyPage() {
  const { t } = useTranslation();
  return (
    <PublicShell showEmergencyFooter={false}>
      <article className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-bold">{t("app.privacy")}</h1>
        <p className="mt-4 text-muted">{t("privacy.comingSoon")}</p>
      </article>
    </PublicShell>
  );
}
