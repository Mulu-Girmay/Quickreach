import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  HeartPulse,
  LocateFixed,
  MapPin,
  Moon,
  ShieldAlert,
  Siren,
  Signal,
  Sun,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { OfficialNumbers } from "../design/shells";
import { useUiStore } from "../app/uiStore";
import { apiFetch } from "../lib/api";
import { incidentsApi } from "../features/incidents/api";
import {
  AlertSubmissionError,
  submitPublicAlert,
} from "../features/alert/api";
import {
  getQueuedAlerts,
  removeQueuedAlert,
  updateQueuedAlert,
} from "../features/alert/offlineQueue";

const CITY_CENTER = { lat: 9.03, lng: 38.74 };
const LAST_LOCATION_KEY = "quickreach_last_known_location";
const HOLD_DURATION_MS = 1100;
const CANCEL_WINDOW_MS = 5000;
const LOCATION_REFINEMENT_MS = 2 * 60 * 1000;
const MY_ALERTS_KEY = "quickreach_my_alerts";
const PUBLIC_AREAS_KEY = "quickreach_public_areas";

function loadCachedAreas() {
  try {
    const raw = window.localStorage.getItem(PUBLIC_AREAS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function rememberAlert(incident, token) {
  const id = incident?._id || incident?.id;
  if (!id || !token) return;
  try {
    const alerts = JSON.parse(window.localStorage.getItem(MY_ALERTS_KEY) || "[]");
    const next = [{ id, token, type: incident.type, status: incident.status || "Sent", location: incident.location_landmark || "Location shared with responders", createdAt: incident.created_at || new Date().toISOString() }, ...alerts.filter((item) => item.id !== id)].slice(0, 30);
    window.localStorage.setItem(MY_ALERTS_KEY, JSON.stringify(next));
  } catch (error) {
    console.warn("Alert history could not be saved on this device:", error);
  }
}

const CATEGORIES = [
  "Medical",
  "Fire",
  "Police",
  "Accident",
  "Disaster",
  "Unsure",
];

const QUESTIONS_BY_CATEGORY = {
  Medical: ["breathing", "conscious", "severeBleeding"],
  Fire: ["fireSpreading", "peopleTrapped"],
  Police: ["immediateDanger", "peopleInjured"],
  Accident: ["peopleInjured", "peopleTrapped"],
  Disaster: ["peopleInjured", "peopleTrapped"],
  Unsure: ["immediateDanger", "peopleInjured"],
};

const OFFICIAL_NUMBERS = [
  { label: "Ambulance", phone: "907" },
  { label: "Fire", phone: "939" },
  { label: "Police", phone: "991" },
];

function createRequestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function getLastKnownLocation() {
  try {
    const saved = window.localStorage.getItem(LAST_LOCATION_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    const isRecent = Date.now() - Number(parsed.timestamp) < 10 * 60 * 1000;
    const isValid =
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      isRecent;
    return isValid
      ? {
          lat: parsed.lat,
          lng: parsed.lng,
          source: "last_known",
          accuracy: parsed.accuracy,
        }
      : null;
  } catch (error) {
    console.error("Saved location could not be read:", error);
    return null;
  }
}

function getReporterId() {
  const key = "quickreach_reporter_id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const suffix =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
  const created = `WEB-${suffix.toUpperCase()}`;
  window.localStorage.setItem(key, created);
  return created;
}

function categoryKey(category) {
  return category.toLocaleLowerCase().replaceAll(" ", "_").replaceAll("-", "_");
}

export function HomeAlertPage() {
  const { t } = useTranslation();
  const darkMode = useUiStore((s) => s.darkMode);
  const toggleDarkMode = useUiStore((s) => s.toggleDarkMode);
  const [locationStatus, setLocationStatus] = useState("searching");
  const [landmark, setLandmark] = useState("");
  const [subCity, setSubCity] = useState("");
  const [subCities, setSubCities] = useState(loadCachedAreas);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showFallback, setShowFallback] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const [alertSubmitted, setAlertSubmitted] = useState(false);
  const [wasSynced, setWasSynced] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null);
  const [incidentToken, setIncidentToken] = useState(null);
  const [queuedRequestId, setQueuedRequestId] = useState(null);
  const [cancelUntil, setCancelUntil] = useState(0);
  const [cancelRemaining, setCancelRemaining] = useState(CANCEL_WINDOW_MS);
  const [isCancelling, setIsCancelling] = useState(false);
  const [category, setCategory] = useState("");
  const [answers, setAnswers] = useState({});
  const [detailsSent, setDetailsSent] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [isSavingDetails, setIsSavingDetails] = useState(false);

  const locationRef = useRef(null);
  const incidentRef = useRef(null);
  const incidentTokenRef = useRef(null);
  const alertSentAtRef = useRef(0);
  const holdTimerRef = useRef(null);
  const holdIntervalRef = useRef(null);
  const pointerInteractionRef = useRef(false);
  const suppressClickRef = useRef(false);
  const currentQuestions = useMemo(
    () => QUESTIONS_BY_CATEGORY[category] || [],
    [category],
  );

  useEffect(() => {
    let active = true;
    apiFetch("/api/agencies/public-areas", { auth: false })
      .then((payload) => {
        if (!active) return;
        const areas = Array.isArray(payload?.areas) ? payload.areas : [];
        setSubCities(areas);
        try {
          window.localStorage.setItem(PUBLIC_AREAS_KEY, JSON.stringify(areas));
        } catch {
          // Ignore storage quota issues for cached area options.
        }
      })
      .catch(() => {
        // Keep cached areas if offline or backend is unreachable.
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationStatus("manual");
      return undefined;
    }

    let active = true;
    const fallbackTimer = window.setTimeout(() => {
      if (!active || locationRef.current) return;
      const recentLocation = getLastKnownLocation();
      if (recentLocation) {
        locationRef.current = recentLocation;
        setLocationStatus("last_known");
      } else {
        setLocationStatus("manual");
      }
    }, 5000);

    const updateLocation = (position) => {
      if (!active) return;
      const nextLocation = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        source: "gps",
        accuracy: position.coords.accuracy,
      };
      locationRef.current = nextLocation;
      setLocationStatus("gps");
      window.localStorage.setItem(
        LAST_LOCATION_KEY,
        JSON.stringify({
          ...nextLocation,
          timestamp: Date.now(),
        }),
      );

      const incident = incidentRef.current;
      const token = incidentTokenRef.current;
      if (
        incident &&
        token &&
        Date.now() - alertSentAtRef.current <= LOCATION_REFINEMENT_MS
      ) {
        void incidentsApi
          .refineLocation(incident._id || incident.id, token, {
            lat: nextLocation.lat,
            lng: nextLocation.lng,
            location_source: "gps_refined",
            location_accuracy: nextLocation.accuracy,
          })
          .catch((error) => {
            console.error("Incident location refinement failed:", error);
          });
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      updateLocation,
      (error) => {
        console.warn("GPS location is unavailable:", error.message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 5000,
      },
    );

    return () => {
      active = false;
      window.clearTimeout(fallbackTimer);
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  useEffect(() => {
    if (!cancelUntil) return undefined;
    const tick = () => setCancelRemaining(Math.max(0, cancelUntil - Date.now()));
    tick();
    const intervalId = window.setInterval(tick, 100);
    return () => window.clearInterval(intervalId);
  }, [cancelUntil]);

  useEffect(() => {
    const handleAlertSynced = (event) => {
      if (event.detail?.client_request_id !== queuedRequestId) return;
      const response = event.detail.response || {};
      const incident = response.incident || null;
      const token = response.incident_access_token || null;
      if (incident) {
        rememberAlert(incident, token);
        incidentRef.current = incident;
        incidentTokenRef.current = token;
        setActiveIncident(incident);
        setIncidentToken(token);
      }
      setQueuedRequestId(null);
      setWasSynced(true);
    };
    window.addEventListener("quickreach-alert-synced", handleAlertSynced);
    return () =>
      window.removeEventListener("quickreach-alert-synced", handleAlertSynced);
  }, [queuedRequestId]);

  useEffect(
    () => () => {
      window.clearTimeout(holdTimerRef.current);
      window.clearInterval(holdIntervalRef.current);
    },
    [],
  );

  const chooseLocation = useCallback(async () => {
    if (locationRef.current?.source === "gps") return locationRef.current;
    if (locationStatus === "searching") {
      const deadline = Date.now() + 5000;
      while (
        Date.now() < deadline &&
        locationRef.current?.source !== "gps"
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
    }
    if (
      locationRef.current?.source === "gps" ||
      locationRef.current?.source === "last_known"
    ) {
      return locationRef.current;
    }
    const recentLocation = getLastKnownLocation();
    if (recentLocation) return recentLocation;
    const selectedSubCity = subCities.find((area) => area.value === subCity);
    if (selectedSubCity && Number.isFinite(selectedSubCity.lat) && Number.isFinite(selectedSubCity.lng)) {
      return {
        lat: selectedSubCity.lat,
        lng: selectedSubCity.lng,
        source: "manual_sub_city_approximate",
        accuracy: 5000,
      };
    }
    return {
      ...CITY_CENTER,
      source: "addis_ababa_approximate",
      accuracy: 10000,
    };
  }, [locationStatus, subCity, subCities]);

  const startHold = (event) => {
    pointerInteractionRef.current = true;
    suppressClickRef.current = false;
    window.clearTimeout(holdTimerRef.current);
    window.clearInterval(holdIntervalRef.current);
    const startedAt = Date.now();
    setHoldProgress(0);
    holdIntervalRef.current = window.setInterval(() => {
      setHoldProgress(
        Math.min(100, ((Date.now() - startedAt) / HOLD_DURATION_MS) * 100),
      );
    }, 40);
    holdTimerRef.current = window.setTimeout(() => {
      window.clearInterval(holdIntervalRef.current);
      setHoldProgress(100);
      suppressClickRef.current = true;
      void sendAlert();
    }, HOLD_DURATION_MS);
    if (event.currentTarget?.setPointerCapture && event.pointerId !== undefined) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const endHold = () => {
    window.clearTimeout(holdTimerRef.current);
    window.clearInterval(holdIntervalRef.current);
    setHoldProgress(0);
  };

  const onAlertButtonClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      pointerInteractionRef.current = false;
      return;
    }
    if (pointerInteractionRef.current) {
      pointerInteractionRef.current = false;
      return;
    }
    void sendAlert();
  };

  const sendAlert = async () => {
    if (isSending || alertSubmitted) return;
    setIsSending(true);
    setErrorMessage("");
    setShowFallback(false);
    try {
      const selectedLocation = await chooseLocation();
      const locationDescription = [
        landmark.trim() ? t("home.landmarkValue", { landmark: landmark.trim() }) : "",
        subCity ? t("home.subCityValue", { subCity }) : "",
        selectedLocation.source.includes("approximate")
          ? t("home.approximateLocation")
          : "",
      ]
        .filter(Boolean)
        .join(". ");
      const requestId = createRequestId();
      const response = await submitPublicAlert(
        {
          type: "Unsure",
          lat: selectedLocation.lat,
          lng: selectedLocation.lng,
          reporter_phone: getReporterId(),
          description: [
            t("home.alertDescription"),
            locationDescription,
          ]
            .filter(Boolean)
            .join(". "),
          source: "web",
          location_source: selectedLocation.source,
          location_accuracy: selectedLocation.accuracy,
          location_landmark: [landmark.trim(), subCity]
            .filter(Boolean)
            .join(" · "),
          client_request_id: requestId,
        },
        (failedAttempts) => {
          if (failedAttempts >= 2) setShowFallback(true);
        },
      );
      const incident = response.incident || null;
      const token = response.incident_access_token || null;
      if (incident) {
        rememberAlert(incident, token);
        incidentRef.current = incident;
        incidentTokenRef.current = token;
        setActiveIncident(incident);
        setIncidentToken(token);
      }
      setQueuedRequestId(response.queued ? response.client_request_id || requestId : null);
      setWasSynced(false);
      alertSentAtRef.current =
        Date.parse(incident?.created_at || "") || Date.now();
      const serverCancelDeadline = Date.parse(
        incident?.cancel_window_ends_at || "",
      );
      const nextCancelUntil = serverCancelDeadline > 0
        ? serverCancelDeadline
        : Date.now() + CANCEL_WINDOW_MS;
      setCancelUntil(nextCancelUntil);
      setCancelRemaining(Math.max(0, nextCancelUntil - Date.now()));
      setAlertSubmitted(true);
    } catch (error) {
      console.error("Emergency alert submission failed:", error);
      if (error instanceof AlertSubmissionError) {
        setShowFallback(error.fallbackRecommended);
      }
      setErrorMessage(error.message || t("errors.alertFailed"));
    } finally {
      setIsSending(false);
    }
  };

  const cancelAlert = async () => {
    if (cancelRemaining <= 0 || isCancelling) return;
    setIsCancelling(true);
    setErrorMessage("");
    try {
      if (activeIncident && incidentToken) {
        await incidentsApi.cancel(
          activeIncident._id || activeIncident.id,
          incidentToken,
          "no_longer_needed",
        );
      } else if (queuedRequestId) {
        await removeQueuedAlert(queuedRequestId);
      }
      incidentRef.current = null;
      incidentTokenRef.current = null;
      setActiveIncident(null);
      setIncidentToken(null);
      setQueuedRequestId(null);
      setWasSynced(false);
      setAlertSubmitted(false);
      setCancelUntil(0);
      setDetailsSent(false);
      setCategory("");
      setAnswers({});
    } catch (error) {
      console.error("Emergency alert cancellation failed:", error);
      setErrorMessage(error.message || t("home.cancelError"));
    } finally {
      setIsCancelling(false);
    }
  };

  const submitAdditionalDetails = async (event) => {
    event.preventDefault();
    if (!category || isSavingDetails || detailsSent) return;
    setIsSavingDetails(true);
    setDetailsError("");
    const selectedAnswers = Object.entries(answers)
      .filter(([, answer]) => answer)
      .map(([question, answer]) => `${t(`home.questions.${question}`)}: ${t(`home.answers.${answer}`)}`);
    const message = [
      t("home.categoryMessage", { category: t(`home.categories.${categoryKey(category)}`) }),
      ...selectedAnswers,
      landmark.trim()
        ? t("home.landmarkValue", { landmark: landmark.trim() })
        : "",
      subCity ? t("home.subCityValue", { subCity }) : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      if (queuedRequestId) {
        const queued = await getQueuedAlerts();
        const current = queued.find(
          (item) => item.client_request_id === queuedRequestId,
        );
        if (!current) throw new Error(t("home.queuedAlertMissing"));
        await updateQueuedAlert(queuedRequestId, {
          type: category,
          triage_answers: answers,
          description: message,
        });
      } else if (activeIncident) {
        await apiFetch("/api/messages", {
          method: "POST",
          auth: false,
          headers: incidentToken
            ? { "x-incident-token": incidentToken }
            : undefined,
          body: {
            incident_id: activeIncident._id || activeIncident.id,
            sender: "citizen",
            message,
          },
        });
      } else {
        throw new Error(t("home.detailsNotAvailable"));
      }
      setDetailsSent(true);
    } catch (error) {
      console.error("Emergency details could not be shared:", error);
      setDetailsError(error.message || t("home.detailsError"));
    } finally {
      setIsSavingDetails(false);
    }
  };

  const locationLabel =
    locationStatus === "gps"
      ? t("home.locationGps")
      : locationStatus === "last_known"
        ? t("home.locationLastKnown")
        : locationStatus === "searching"
          ? t("connection.gpsSearching")
          : subCity
            ? t("home.locationSubCity", { subCity })
            : t("home.locationApproximate");

  const questionsForCategory = currentQuestions.map((question) => ({
    key: question,
    label: t(`home.questions.${question}`),
  }));

  return (
    <div data-theme={darkMode ? "dark" : undefined} className="min-h-screen bg-page text-foreground">
      <a className="skip-link" href="#home-alert-content">
        {t("app.skipToContent")}
      </a>
      <header className="border-b border-border bg-page">
        <div className="mx-auto flex min-h-[72px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="inline-flex min-h-12 items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-alert text-white">
              <Siren aria-hidden="true" size={23} />
            </span>
            <span>
              <span className="block text-lg font-bold leading-tight">QuickReach</span>
              <span className="block text-xs text-muted">{t("home.headerSubtitle")}</span>
            </span>
          </Link>
          <nav aria-label={t("app.menu")} className="flex items-center gap-2">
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
              <HeartPulse aria-hidden="true" size={18} />
              <span className="hidden sm:inline">{t("app.firstAid")}</span>
            </Link>
            <button
              onClick={toggleDarkMode}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted hover:bg-surface"
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <Link
              to="/login"
              className="inline-flex min-h-12 items-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-surface"
            >
              {t("app.signIn")}
            </Link>
          </nav>
        </div>
      </header>

      <main
        id="home-alert-content"
        className="mx-auto grid min-h-[calc(100vh-180px)] max-w-6xl content-start gap-6 px-4 pb-36 pt-6 sm:px-6 sm:pt-10 md:pb-10"
      >
        {!alertSubmitted ? (
          <div className="grid items-center gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-12">
            <section className="grid justify-items-center text-center lg:justify-items-start lg:text-left">
              <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-[var(--color-danger-bg)] px-3 py-1.5 text-sm font-semibold text-[var(--color-danger-text)]">
                <ShieldAlert aria-hidden="true" size={17} />
                {t("home.publicService")}
              </div>
              <h1 className="max-w-xl text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                {t("home.title")}
              </h1>
              <p className="mt-3 max-w-lg text-base leading-7 text-muted sm:text-lg">
                {t("home.subtitle")}
              </p>

              <div className="mt-7 grid justify-items-center gap-4 lg:justify-items-start">
                <button
                  type="button"
                  disabled={isSending}
                  onPointerDown={startHold}
                  onPointerUp={endHold}
                  onPointerCancel={endHold}
                  onLostPointerCapture={endHold}
                  onClick={onAlertButtonClick}
                  onKeyDown={(event) => {
                    if (
                      (event.key === " " || event.key === "Enter") &&
                      !event.repeat
                    ) {
                      event.preventDefault();
                      void sendAlert();
                    }
                  }}
                  onContextMenu={(event) => event.preventDefault()}
                  aria-describedby="alert-button-help"
                  className="relative grid h-56 w-56 touch-none select-none place-items-center overflow-hidden rounded-full bg-alert text-white shadow-[0_14px_38px_rgba(198,40,40,0.26)] transition-transform hover:scale-[1.02] active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 sm:h-64 sm:w-64"
                >
                  <span
                    className="absolute inset-y-0 left-0 bg-alert-hover transition-[width] duration-75"
                    style={{ width: `${holdProgress}%` }}
                    aria-hidden="true"
                  />
                  <span className="relative grid justify-items-center gap-2 px-4 text-center">
                    {isSending ? (
                      <span className="h-10 w-10 animate-spin rounded-full border-4 border-white border-r-transparent" />
                    ) : (
                      <ShieldAlert aria-hidden="true" size={48} strokeWidth={1.8} />
                    )}
                    <span className="text-2xl font-bold">
                      {isSending ? t("home.sending") : t("home.alertButton")}
                    </span>
                    <span className="text-sm font-medium text-white/90">
                      {isSending ? t("home.sendingHelp") : t("home.holdToSend")}
                    </span>
                  </span>
                </button>
                <p id="alert-button-help" className="max-w-sm text-sm text-muted">
                  {t("home.buttonHelp")}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-center gap-2 text-sm lg:justify-start">
                {locationStatus === "searching" ? (
                  <LocateFixed aria-hidden="true" className="text-accent" size={17} />
                ) : locationStatus === "gps" ? (
                  <CheckCircle2 aria-hidden="true" className="text-success" size={17} />
                ) : (
                  <MapPin aria-hidden="true" className="text-warning" size={17} />
                )}
                <span className="font-medium">{locationLabel}</span>
                {locationStatus === "manual" && (
                  <span className="text-xs text-muted">
                    {t("home.wontBlockSend")}
                  </span>
                )}
              </div>
            </section>

            <section className="grid gap-4">
              <div className="rounded-2xl border border-border bg-page p-5 shadow-sm sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--color-icon-accent-bg)] text-accent">
                    <MapPin aria-hidden="true" size={20} />
                  </span>
                  <div>
                    <h2 className="font-bold">{t("home.locationTitle")}</h2>
                    <p className="mt-1 text-sm leading-6 text-muted">
                      {t("home.locationDescription")}
                    </p>
                  </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-sm font-semibold">
                    {t("home.subCityLabel")}
                    <select
                      value={subCity}
                      onChange={(event) => setSubCity(event.target.value)}
                      className="min-h-12 w-full rounded-lg border border-border bg-page px-3 text-base font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <option value="">{t("home.subCityPlaceholder")}</option>
                      {subCities.map((area) => (
                        <option key={area.value} value={area.value}>
                          {t(`home.subCities.${categoryKey(area.value)}`, { defaultValue: area.value })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1.5 text-sm font-semibold">
                    {t("home.landmarkLabel")}
                    <input
                      value={landmark}
                      onChange={(event) => setLandmark(event.target.value)}
                      className="min-h-12 w-full rounded-lg border border-border bg-page px-3 text-base font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      placeholder={t("home.landmarkPlaceholder")}
                      autoComplete="street-address"
                    />
                  </label>
                </div>
                <p className="mt-3 text-xs leading-5 text-muted">
                  {locationStatus === "manual"
                    ? t("home.approximateLocation")
                    : locationStatus === "last_known"
                      ? t("home.lastKnownDescription")
                      : t("home.locationPrivacy")}
                </p>
              </div>

              <div className="rounded-2xl border border-border bg-page p-5 shadow-sm sm:p-6">
                <div className="flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface text-muted">
                    <Signal aria-hidden="true" size={19} />
                  </span>
                  <div>
                    <h2 className="font-bold">{t("home.whatHappensTitle")}</h2>
                    <p className="mt-1 text-sm leading-6 text-muted">
                      {t("home.whatHappensDescription")}
                    </p>
                  </div>
                </div>
                <Link
                  to="/first-aid"
                  className="mt-4 inline-flex min-h-12 items-center gap-2 font-semibold text-accent underline underline-offset-2"
                >
                  {t("home.firstAidLink")}
                  <ArrowUpRight aria-hidden="true" size={16} />
                </Link>
              </div>
            </section>
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-3xl gap-5">
            <section className="rounded-2xl border border-[var(--color-ok-border)] bg-[var(--color-ok-bg)] p-5 sm:p-7">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-success"
                  size={25}
                />
                <div className="min-w-0 flex-1">
                  <h1 className="text-xl font-bold sm:text-2xl">
                    {queuedRequestId ? t("home.alertQueuedTitle") : t("home.alertSentTitle")}
                  </h1>
                  <p className="mt-1 text-sm leading-6 text-[var(--color-ok-text)]">
                    {queuedRequestId
                      ? t("home.alertQueuedDescription")
                      : wasSynced
                        ? t("home.alertSyncedDescription")
                        : t("home.alertSentDescription")}
                  </p>
                </div>
              </div>
              {cancelRemaining > 0 && (
                <div className="mt-5 rounded-xl border border-[var(--color-ok-border)] bg-page p-4">
                  <div className="flex items-center justify-between gap-4">
                    <p className="text-sm font-semibold">
                      {t("home.cancelWindow", {
                        seconds: Math.ceil(cancelRemaining / 1000),
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={cancelAlert}
                      disabled={isCancelling}
                      className="inline-flex min-h-12 items-center rounded-lg border border-[var(--color-danger-border)] px-4 text-sm font-bold text-alert hover:bg-[var(--color-danger-bg)] disabled:opacity-60"
                    >
                      {isCancelling ? t("home.cancelling") : t("home.cancelAlert")}
                    </button>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={t("home.cancelProgress")}
                    aria-valuemin={0}
                    aria-valuemax={CANCEL_WINDOW_MS}
                    aria-valuenow={cancelRemaining}
                    className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--color-ok-border)]"
                  >
                    <span
                      className="block h-full rounded-full bg-success transition-[width]"
                      style={{
                        width: `${(cancelRemaining / CANCEL_WINDOW_MS) * 100}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {cancelRemaining <= 0 && (
                <p className="mt-4 text-sm text-muted">
                  {t("home.cancelWindowEnded")}
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-border bg-page p-5 shadow-sm sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold">{t("home.addDetailsTitle")}</h2>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    {t("home.addDetailsDescription")}
                  </p>
                </div>
                <ChevronDown aria-hidden="true" className="mt-1 text-muted" size={20} />
              </div>
              <form onSubmit={submitAdditionalDetails} className="mt-5 grid gap-5">
                <fieldset>
                  <legend className="mb-3 text-sm font-bold">
                    {t("home.categoryLabel")}
                  </legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {CATEGORIES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={category === item}
                        onClick={() => {
                          setCategory(item);
                          setAnswers({});
                          setDetailsSent(false);
                        }}
                        className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors ${
                          category === item
                            ? "border-alert bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]"
                            : "border-border bg-page text-foreground hover:bg-surface"
                        }`}
                      >
                        {category === item && <Check aria-hidden="true" size={16} />}
                        {t(`home.categories.${categoryKey(item)}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                {category && (
                  <fieldset className="grid gap-4">
                    <legend className="text-sm font-bold">
                      {t("home.quickQuestions")}
                    </legend>
                    {questionsForCategory.map((question) => (
                      <div
                        key={question.key}
                        className="grid gap-2 border-b border-border pb-3 last:border-0"
                      >
                        <p className="text-sm font-medium">{question.label}</p>
                        <div className="grid grid-cols-3 gap-2">
                          {["yes", "no", "unsure"].map((answer) => (
                            <button
                              key={answer}
                              type="button"
                              aria-pressed={answers[question.key] === answer}
                              onClick={() =>
                                setAnswers((current) => ({
                                  ...current,
                                  [question.key]: answer,
                                }))
                              }
                              className={`min-h-12 rounded-lg border px-2 text-sm font-semibold ${
                                answers[question.key] === answer
                                  ? "border-accent bg-[var(--color-icon-accent-bg)] text-accent"
                                  : "border-border bg-page text-foreground"
                              }`}
                            >
                              {t(`home.answers.${answer}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </fieldset>
                )}
                {detailsError && (
                  <p role="alert" className="text-sm font-semibold text-alert">
                    {detailsError}
                  </p>
                )}
                {detailsSent ? (
                  <p role="status" className="flex items-center gap-2 text-sm font-semibold text-success">
                    <CheckCircle2 aria-hidden="true" size={18} />
                    {t("home.detailsSent")}
                  </p>
                ) : (
                  <button
                    type="submit"
                    disabled={!category || isSavingDetails}
                    className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    {isSavingDetails ? t("home.savingDetails") : t("home.shareDetails")}
                  </button>
                )}
              </form>
            </section>

            {category && (
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--color-info-border)] bg-[var(--color-info-bg)] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div className="flex items-start gap-3">
                  <HeartPulse aria-hidden="true" className="mt-0.5 text-accent" size={22} />
                  <div>
                    <h2 className="font-bold">{t("home.firstAidTitle")}</h2>
                    <p className="mt-1 text-sm leading-6 text-muted">
                      {t("home.firstAidDescription")}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/first-aid?category=${encodeURIComponent(categoryKey(category))}`}
                  className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-lg border border-[var(--color-info-border)] bg-page px-4 text-sm font-bold text-accent"
                >
                  {t("home.openFirstAid")}
                  <ArrowUpRight aria-hidden="true" size={16} />
                </Link>
              </section>
            )}
          </div>
        )}

        {(errorMessage || showFallback) && (
          <div className="mx-auto grid w-full max-w-3xl gap-3">
            {errorMessage && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--color-danger-border)] bg-[var(--color-danger-bg)] p-4 text-sm text-[var(--color-danger-text)]">
                <AlertCircle aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
                <span>{errorMessage}</span>
              </div>
            )}
            {showFallback && (
              <div className="rounded-xl border border-[var(--color-warning-border)] bg-[var(--color-warning-bg)] p-4">
                <p className="font-bold">{t("home.fallbackTitle")}</p>
                <p className="mt-1 text-sm text-[var(--color-warning-text)]">
                  {t("home.fallbackDescription")}
                </p>
                <a
                  className="mt-3 inline-flex min-h-12 items-center rounded-lg border border-[var(--color-warning-border)] bg-page px-4 text-sm font-bold text-[var(--color-warning-text)]"
                  href={`sms:?body=${encodeURIComponent(t("home.smsMessage"))}`}
                >
                  {t("home.smsFallback")}
                </a>
              </div>
            )}
          </div>
        )}

        {alertSubmitted && (
          <div className="mx-auto flex w-full max-w-3xl justify-between gap-3">
            {activeIncident && (
              <span className="inline-flex min-h-12 items-center gap-2 text-sm text-muted">
                <TriangleAlert aria-hidden="true" size={17} />
                {t("home.incidentReference", {
                  id: String(activeIncident._id || activeIncident.id).slice(-6).toUpperCase(),
                })}
              </span>
            )}
            {activeIncident && incidentToken && (
              <Link
                to={`/track/${encodeURIComponent(
                  String(activeIncident._id || activeIncident.id),
                )}?token=${encodeURIComponent(incidentToken)}`}
                className="inline-flex min-h-12 items-center rounded-lg px-3 text-sm font-semibold text-accent underline underline-offset-2"
              >
                {t("home.trackAlert")}
              </Link>
            )}
            <button
              type="button"
              className="inline-flex min-h-12 items-center rounded-lg px-4 text-sm font-semibold text-muted underline underline-offset-2"
              onClick={() => {
                if (cancelRemaining > 0) return;
                incidentRef.current = null;
                incidentTokenRef.current = null;
                setAlertSubmitted(false);
                setActiveIncident(null);
                setIncidentToken(null);
                setQueuedRequestId(null);
                setWasSynced(false);
                setCategory("");
                setAnswers({});
              }}
            >
              {t("home.done")}
            </button>
          </div>
        )}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-page/95 px-3 py-2 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur md:static md:border-t-0 md:bg-transparent md:px-6 md:pb-6 md:shadow-none">
        <div className="mx-auto max-w-6xl">
          <OfficialNumbers
            title={t("emergency.officialNumbers")}
            numbers={OFFICIAL_NUMBERS.map((number) => ({
              ...number,
              label: t(`home.officialNumbers.${number.phone}`),
            }))}
          />
        </div>
      </div>
    </div>
  );
}
