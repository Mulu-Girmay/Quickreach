import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  Tooltip,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  MapPin,
  MessageSquareText,
  Phone,
  Radio,
  ShieldAlert,
  Siren,
  Flame,
  ShieldCheck,
  Video,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ConfirmDialog, EmptyState, ErrorState, Skeleton, Spinner } from "../design/ui";
import {
  incidentsApi,
} from "../features/incidents/api";
import { useUiStore } from "../app/uiStore";
import { useSocket } from "../lib/socket/useSocket";
import { ApiError } from "../lib/api/client";

const OFFICIAL_NUMBERS = [
  { phone: "907", Icon: Phone },
  { phone: "939", Icon: Flame },
  { phone: "991", Icon: ShieldCheck },
];

const TRACKING_STEPS = [
  "sent",
  "received",
  "acknowledged",
  "assigned",
  "enRoute",
  "arrived",
];

const CLOSED_STATUSES = new Set(["Resolved", "Cancelled", "False alarm"]);

const incidentPin = L.divIcon({
  className: "",
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  html: '<span style="display:grid;width:32px;height:32px;place-items:center;border:3px solid #fff;border-radius:50%;background:#c62828;color:#fff;font-size:16px;font-weight:700;box-shadow:0 2px 8px #0004">●</span>',
});

const responderPin = L.divIcon({
  className: "",
  iconSize: [32, 32],
  iconAnchor: [16, 16],
  html: '<span style="display:grid;width:32px;height:32px;place-items:center;border:3px solid #fff;border-radius:50%;background:#2452dc;color:#fff;font-size:16px;font-weight:700;box-shadow:0 2px 8px #0004">✦</span>',
});

function isValidPosition(lat, lng) {
  return (
    lat !== null &&
    lat !== undefined &&
    lat !== "" &&
    lng !== null &&
    lng !== undefined &&
    lng !== "" &&
    Number.isFinite(Number(lat)) &&
    Number.isFinite(Number(lng))
  );
}

function getPosition(record) {
  if (!record || !isValidPosition(record.lat, record.lng)) return null;
  return [Number(record.lat), Number(record.lng)];
}

function buildSchematicRoads(incidentPosition, responderPosition) {
  const positions = [incidentPosition, responderPosition].filter(Boolean);
  const centerLat =
    positions.reduce((sum, position) => sum + position[0], 0) / positions.length;
  const centerLng =
    positions.reduce((sum, position) => sum + position[1], 0) / positions.length;
  const latSpan = Math.max(
    0.003,
    ...positions.map((position) => Math.abs(position[0] - centerLat) * 2.4),
  );
  const lngSpan = Math.max(
    0.003,
    ...positions.map((position) => Math.abs(position[1] - centerLng) * 2.4),
  );
  const roads = [];

  for (let index = 0; index < 5; index += 1) {
    const ratio = index / 4 - 0.5;
    roads.push([
      [centerLat - latSpan, centerLng + ratio * lngSpan],
      [centerLat + latSpan, centerLng + ratio * lngSpan],
    ]);
    roads.push([
      [centerLat + ratio * latSpan, centerLng - lngSpan],
      [centerLat + ratio * latSpan, centerLng + lngSpan],
    ]);
  }
  return roads;
}

function FitTrackingMap({ incidentPosition, responderPosition }) {
  const map = useMap();

  useEffect(() => {
    const positions = [incidentPosition, responderPosition].filter(Boolean);
    if (positions.length > 1) {
      map.fitBounds(L.latLngBounds(positions), { padding: [40, 40], maxZoom: 15 });
    } else {
      map.setView(incidentPosition, 14);
    }
  }, [incidentPosition, responderPosition, map]);

  return null;
}

function TrackingMap({ incident, responder, eta }) {
  const { t } = useTranslation();
  const incidentPosition = useMemo(
    () => getPosition(incident),
    [incident],
  );
  const responderPosition = useMemo(
    () => getPosition(responder),
    [responder],
  );

  if (!incidentPosition) {
    return (
      <section
        aria-label={t("tracking.mapLabel")}
        className="grid min-h-56 place-items-center rounded-xl border border-border bg-slate-100 p-4 text-center md:min-h-72"
      >
        <EmptyState
          title={t("tracking.locationUnavailable")}
          description={t("tracking.locationUnavailableDescription")}
        />
      </section>
    );
  }

  const roads = buildSchematicRoads(incidentPosition, responderPosition);
  const center = responderPosition
    ? [
        (incidentPosition[0] + responderPosition[0]) / 2,
        (incidentPosition[1] + responderPosition[1]) / 2,
      ]
    : incidentPosition;

  return (
    <section
      aria-label={t("tracking.mapLabel")}
      className="relative h-56 overflow-hidden rounded-xl border border-border bg-[#f1f3f5] md:h-72"
    >
      <div className="absolute left-3 top-3 z-[500] inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-white/95 px-3 text-xs font-semibold text-foreground shadow-sm">
        <Clock3 aria-hidden="true" size={14} className="text-accent" />
        {eta == null
          ? t("tracking.etaPending")
          : t("tracking.etaMinutes", { minutes: eta })}
      </div>
      <MapContainer
        center={center}
        zoom={14}
        zoomControl={false}
        attributionControl={false}
        scrollWheelZoom={false}
        dragging={false}
        doubleClickZoom={false}
        keyboard={false}
        className="h-full w-full bg-[#f1f3f5]"
        aria-label={t("tracking.mapAccessibleLabel")}
      >
        {roads.map((road, index) => (
          <Polyline
            key={`road-${index}`}
            positions={road}
            pathOptions={{ color: "#d5d9de", weight: 7, opacity: 0.95 }}
          />
        ))}
        {responderPosition && (
          <Polyline
            positions={[incidentPosition, responderPosition]}
            pathOptions={{
              color: "#2452dc",
              weight: 3,
              dashArray: "7 7",
              opacity: 0.95,
            }}
          />
        )}
        <Marker
          position={incidentPosition}
          icon={incidentPin}
          title={t("tracking.you")}
          alt={t("tracking.you")}
        >
          <Tooltip permanent direction="bottom" offset={[0, 12]}>
            {t("tracking.you")}
          </Tooltip>
        </Marker>
        {responderPosition && (
          <Marker
            position={responderPosition}
            icon={responderPin}
            title={responder?.name || t("tracking.responder")}
            alt={responder?.name || t("tracking.responder")}
          >
            <Tooltip permanent direction="bottom" offset={[0, 12]}>
              {responder?.name || t("tracking.responder")}
            </Tooltip>
          </Marker>
        )}
        <FitTrackingMap
          incidentPosition={incidentPosition}
          responderPosition={responderPosition}
        />
      </MapContainer>
      <p className="absolute bottom-2 right-2 z-[500] rounded bg-white/90 px-2 py-1 text-[10px] text-muted">
        {t("tracking.mapNote")}
      </p>
    </section>
  );
}

function findEventTime(events, predicate) {
  const event = events.find(predicate);
  return event?.at || event?.created_at || null;
}

function getStageTimes(incident, events) {
  const getEventTime = (types) =>
    findEventTime(events, (event) => types.includes(event.type));
  const statusEventTime = (status) =>
    findEventTime(
      events,
      (event) =>
        event.type === "incident.status_changed" &&
        event.data?.status === status,
    );

  return [
    incident.created_at || null,
    incident.created_at || null,
    incident.acknowledged_at || getEventTime(["incident.acknowledged"]) ||
      statusEventTime("Acknowledged"),
    incident.assigned_at || getEventTime(["incident.accepted"]),
    incident.en_route_at || getEventTime(["volunteer.en_route"]),
    getEventTime(["volunteer.on_scene"]) || statusEventTime("On scene"),
  ];
}

function getCurrentStep(status = "") {
  switch (status.toLowerCase()) {
    case "pending":
      return 2;
    case "acknowledged":
      return 2;
    case "dispatched":
      return 3;
    case "en route":
      return 4;
    case "on scene":
    case "resolved":
      return 5;
    default:
      return 1;
  }
}

function formatTime(value, t) {
  if (!value) return t("tracking.timePending");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return t("tracking.timePending");
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getAlertReference(incidentId) {
  const numericSuffix = String(incidentId).match(/\d+$/)?.[0];
  return numericSuffix
    ? numericSuffix.slice(-4).padStart(4, "0")
    : String(incidentId).slice(-6).toUpperCase();
}

function StatusTimeline({ incident, events }) {
  const { t } = useTranslation();
  const currentStep = getCurrentStep(incident.status);
  const stageTimes = getStageTimes(incident, events);
  const status = incident.status || "Pending";
  const isComplete = status === "Resolved";
  const isCancelled = status === "Cancelled" || status === "False alarm";

  return (
    <section
      aria-label={t("tracking.timelineLabel")}
      className="rounded-xl border border-border bg-surface px-2 py-3 sm:px-4"
    >
      <ol className="grid grid-cols-6 gap-1">
        {TRACKING_STEPS.map((step, index) => {
          const current = !isCancelled && !isComplete && index === currentStep;
          const completed =
            index < 2 ||
            (!isCancelled &&
              (isComplete ||
                (!current && (index < currentStep || Boolean(stageTimes[index])))));
          return (
            <li
              key={step}
              aria-current={current ? "step" : undefined}
              className="grid min-w-0 justify-items-center gap-1 text-center"
            >
              <span
                className={`grid h-7 w-7 place-items-center rounded-full text-white ${
                  completed
                    ? "bg-success"
                    : current
                      ? "bg-accent"
                      : "border border-border bg-white text-muted"
                }`}
              >
                {completed ? (
                  <Check aria-hidden="true" size={15} strokeWidth={3} />
                ) : current ? (
                  <Activity aria-hidden="true" size={15} />
                ) : (
                  <MapPin aria-hidden="true" size={13} />
                )}
              </span>
              <span
                className={`text-[10px] font-semibold leading-tight sm:text-xs ${
                  current ? "text-accent" : "text-foreground"
                }`}
              >
                {t(`tracking.steps.${step}`)}
              </span>
              <time className="text-[10px] text-muted">
                {formatTime(stageTimes[index], t)}
              </time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function ResponderCard({
  responder,
  onChat,
  onVideo,
  onCall,
  isStartingVideo,
}) {
  const { t } = useTranslation();

  return (
    <section
      aria-label={t("tracking.responderCardLabel")}
      className="rounded-xl border border-border bg-surface p-3 sm:p-4"
    >
      {responder ? (
        <>
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-blue-50 text-accent">
              <ShieldAlert aria-hidden="true" size={22} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold text-foreground">
                {responder.name || t("tracking.responder")}
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                {t("tracking.responderRole")}
                {responder.distance_km != null &&
                  ` · ${t("tracking.distanceKm", {
                    distance: Number(responder.distance_km).toFixed(1),
                  })}`}
              </p>
            </div>
            <span className="inline-flex min-h-8 shrink-0 items-center rounded-full bg-accent px-3 text-xs font-bold text-white">
              {responder.estimated_eta_minutes == null
                ? t("tracking.etaShortPending")
                : t("tracking.etaMinutes", {
                    minutes: responder.estimated_eta_minutes,
                  })}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onChat}
              className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg bg-accent px-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <MessageSquareText aria-hidden="true" size={16} />
              {t("tracking.chat")}
            </button>
            <button
              type="button"
              onClick={onVideo}
              disabled={isStartingVideo}
              className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-2 text-sm font-semibold text-foreground hover:bg-slate-50 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {isStartingVideo ? (
                <Spinner label={t("tracking.startingVideo")} size="small" />
              ) : (
                <Video aria-hidden="true" size={16} />
              )}
              {t("tracking.video")}
            </button>
            <button
              type="button"
              onClick={onCall}
              className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-2 text-sm font-semibold text-foreground hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Phone aria-hidden="true" size={16} />
              {t("tracking.call")}
            </button>
          </div>
        </>
      ) : (
        <EmptyState
          title={t("tracking.waitingResponderTitle")}
          description={t("tracking.waitingResponderDescription")}
        />
      )}
    </section>
  );
}

function ChatPanel({
  messages,
  isSending,
  onQuickReply,
  actionError,
  actionNotice,
}) {
  const { t } = useTranslation();
  const replies = ["safe", "needAmbulance", "cantTalk"];

  return (
    <section
      id="tracking-messages"
      aria-label={t("tracking.chatLabel")}
      className="grid gap-3 rounded-xl border border-border bg-surface p-3 sm:p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">{t("tracking.messagesTitle")}</h2>
        <MessageSquareText aria-hidden="true" size={16} className="text-muted" />
      </div>
      <div
        className="grid max-h-40 gap-2 overflow-y-auto"
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
      >
        {messages.length ? (
          messages.map((message, index) => (
            <article
              key={message._id || message.id || `${message.created_at}-${index}`}
              className="rounded-lg border border-border bg-white px-3 py-2 text-xs leading-5"
            >
              <p className="font-semibold text-foreground">
                {message.message}
              </p>
              {message.created_at && (
                <time className="mt-1 block text-[10px] text-muted">
                  {formatTime(message.created_at, t)}
                </time>
              )}
            </article>
          ))
        ) : (
          <p className="rounded-lg border border-border bg-white px-3 py-3 text-xs text-muted">
            {t("tracking.noMessages")}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {replies.map((reply) => (
          <button
            key={reply}
            type="button"
            disabled={isSending}
            onClick={() => onQuickReply(t(`tracking.quickReplies.${reply}`))}
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-border bg-white px-3 text-xs font-semibold text-foreground hover:bg-slate-50 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {t(`tracking.quickReplies.${reply}`)}
          </button>
        ))}
      </div>
      {actionNotice && (
        <p role="status" className="text-xs font-medium text-success">
          {actionNotice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-xs font-medium text-alert">
          {actionError}
        </p>
      )}
    </section>
  );
}

function getVisibleCategory(incident, messages, t) {
  if (incident.type && incident.type !== "Unsure") return incident.type;
  const categoryMessage = messages.find(
    (message) =>
      message.sender === "citizen" &&
      message.message.startsWith("Emergency category:"),
  );
  if (!categoryMessage) return incident.type || t("tracking.categoryPending");
  return categoryMessage.message
    .slice("Emergency category:".length)
    .trim();
}

async function loadTrackingData(incidentId, token) {
  const [incidentResponse, eventsResponse, responderResponse, messagesResponse] =
    await Promise.all([
      incidentsApi.getById(incidentId, token),
      incidentsApi.getEvents(incidentId, new Date(0).toISOString(), token),
      incidentsApi.getResponder(incidentId, token),
      incidentsApi.getMessages(incidentId, token),
    ]);

  return {
    incident: incidentResponse.incident,
    events: eventsResponse.events || [],
    responder: responderResponse.responder,
    messages: messagesResponse.messages || [],
  };
}

function createMeetingRoomName() {
  const roomId =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
  return `QuickReach-${roomId}`;
}

function TrackingHeader({ incident, incidentId, onCancel, canCancel }) {
  const { t } = useTranslation();
  const reference = getAlertReference(incidentId);
  const category = getVisibleCategory(incident, [], t);
  const location =
    incident.location_landmark || t("tracking.locationNotProvided");

  return (
    <header className="border-b border-border bg-white">
      <div className="mx-auto flex min-h-[60px] max-w-6xl items-center justify-between gap-3 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-alert text-white">
            <Siren aria-hidden="true" size={20} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-bold sm:text-base">
              {t("tracking.alertReference", { reference })}
              {category && ` · ${category}`}
            </h1>
            <p className="truncate text-[11px] text-muted sm:text-xs">
              {location}
            </p>
          </div>
        </div>
        {canCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-foreground hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-4 sm:text-sm"
          >
            {t("tracking.cancelAlert")}
          </button>
        )}
      </div>
    </header>
  );
}

function TrackingFooter() {
  const { t } = useTranslation();
  return (
    <footer
      id="official-emergency-numbers"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface px-3 py-2 md:static md:mt-auto md:px-6"
    >
      <div className="mx-auto grid max-w-6xl items-center gap-2 md:grid-cols-[1fr_auto]">
        <h2 className="text-[10px] font-semibold uppercase tracking-wide text-muted md:text-xs">
          {t("emergency.officialNumbers")}
        </h2>
        <section
          aria-label={t("emergency.officialNumbers")}
          className="grid grid-cols-3 gap-1 sm:gap-2"
        >
          {OFFICIAL_NUMBERS.map(({ phone, Icon }) => (
            <a
              key={phone}
              href={`tel:${phone}`}
              className="inline-flex min-h-12 items-center justify-center gap-1 rounded-lg border border-border bg-white px-2 text-[10px] font-semibold text-foreground hover:bg-slate-50 sm:gap-2 sm:px-3 sm:text-xs"
            >
              <Icon aria-hidden="true" size={14} className="shrink-0 text-accent" />
              <span className="hidden sm:inline">{t(`home.officialNumbers.${phone}`)}</span>
              <span className="sm:hidden">{t(`home.officialNumbers.${phone}`).split(" ")[0]}</span>
              <span className="font-mono">({phone})</span>
            </a>
          ))}
        </section>
      </div>
    </footer>
  );
}

export function IncidentTrackingPage() {
  const { t } = useTranslation();
  const { incidentId } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const queryClient = useQueryClient();
  const connection = useUiStore((state) => state.connection);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isSendingReply, setIsSendingReply] = useState(false);
  const [isStartingVideo, setIsStartingVideo] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const queryKey = useMemo(
    () => ["incident-tracking", incidentId, token],
    [incidentId, token],
  );

  const trackingQuery = useQuery({
    queryKey,
    queryFn: () => loadTrackingData(incidentId, token),
    enabled: Boolean(incidentId && token),
    retry: 1,
    refetchOnWindowFocus: true,
  });

  const refreshTracking = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

  useSocket({
    enabled: Boolean(incidentId && token),
    incidentId: incidentId && token ? incidentId : undefined,
    incidentToken: token || undefined,
    onEvent: refreshTracking,
    onMissedEvents: refreshTracking,
  });

  const incident = trackingQuery.data?.incident;
  const messages = trackingQuery.data?.messages || [];
  const responder = trackingQuery.data?.responder;
  const closed = Boolean(incident && CLOSED_STATUSES.has(incident.status));

  const sendQuickReply = async (message) => {
    if (!incidentId || !token || isSendingReply) return;
    setIsSendingReply(true);
    setActionError("");
    setActionNotice("");
    try {
      const savedMessage = await incidentsApi.sendMessage(
        incidentId,
        token,
        message,
      );
      queryClient.setQueryData(queryKey, (current) =>
        current
          ? { ...current, messages: [...current.messages, savedMessage] }
          : current,
      );
    } catch (error) {
      console.error("Tracking message could not be sent:", error);
      setActionError(error.message || t("tracking.messageError"));
    } finally {
      setIsSendingReply(false);
    }
  };

  const startVideoCall = async () => {
    if (!incidentId || !token || isStartingVideo) return;
    const meetingWindow = window.open("about:blank", "_blank");
    if (!meetingWindow) {
      setActionError(t("tracking.videoPopupBlocked"));
      return;
    }

    setIsStartingVideo(true);
    setActionError("");
    setActionNotice("");
    const meetingUrl = `https://meet.jit.si/${createMeetingRoomName()}`;
    try {
      const savedMessage = await incidentsApi.sendMessage(
        incidentId,
        token,
        t("tracking.videoInviteMessage", { url: meetingUrl }),
      );
      queryClient.setQueryData(queryKey, (current) =>
        current
          ? { ...current, messages: [...current.messages, savedMessage] }
          : current,
      );
      meetingWindow.opener = null;
      meetingWindow.location.href = meetingUrl;
      setActionNotice(t("tracking.videoLinkShared"));
    } catch (error) {
      meetingWindow.close();
      console.error("Video call link could not be shared:", error);
      setActionError(error.message || t("tracking.videoError"));
    } finally {
      setIsStartingVideo(false);
    }
  };

  const cancelIncident = async () => {
    if (!incidentId || !token || isCancelling) return;
    setIsCancelling(true);
    setActionError("");
    try {
      const result = await incidentsApi.cancel(
        incidentId,
        token,
        "no_longer_needed",
      );
      queryClient.setQueryData(queryKey, (current) =>
        current
          ? { ...current, incident: result.incident }
          : current,
      );
      setIsCancelOpen(false);
      setActionNotice(t("tracking.cancelledNotice"));
    } catch (error) {
      console.error("Incident could not be cancelled:", error);
      setActionError(error.message || t("tracking.cancelError"));
    } finally {
      setIsCancelling(false);
    }
  };

  const scrollToChat = () => {
    document.getElementById("tracking-messages")?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  };

  const showOfficialNumbers = () => {
    setActionNotice(t("tracking.callNotice"));
    document.getElementById("official-emergency-numbers")?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
  };

  const headerIncident = incident || { type: t("tracking.incident") };
  const connectionLabel = {
    sending: t("connection.sending"),
    queued: t("connection.queued"),
    sent: t("connection.online"),
    offline: t("connection.offline"),
    reconnecting: t("connection.reconnecting"),
    online: t("connection.online"),
  }[connection];
  const hasAccess = Boolean(incidentId && token);

  if (!hasAccess) {
    return (
      <TrackingPageShell
        incident={headerIncident}
        incidentId={incidentId || ""}
        connection={connection}
        connectionLabel={connectionLabel}
      >
        <ErrorState message={t("tracking.accessRequired")} />
        <p className="mt-4 text-sm text-muted">
          <Link to="/" className="font-semibold text-accent underline">
            {t("tracking.returnHome")}
          </Link>
        </p>
      </TrackingPageShell>
    );
  }

  if (trackingQuery.isPending) {
    return (
      <TrackingPageShell
        incident={headerIncident}
        incidentId={incidentId}
        connection={connection}
        connectionLabel={connectionLabel}
      >
        <div className="grid gap-4" aria-label={t("tracking.loadingLabel")}>
          <Skeleton className="h-20 rounded-xl" />
          <div className="grid gap-4 md:grid-cols-[1.2fr_0.9fr]">
            <Skeleton className="h-56 rounded-xl md:h-72" />
            <div className="grid gap-4">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-48 rounded-xl" />
            </div>
          </div>
        </div>
      </TrackingPageShell>
    );
  }

  if ((trackingQuery.isError && !trackingQuery.data) || !incident) {
    const message =
      trackingQuery.error instanceof ApiError &&
      [401, 403, 404].includes(trackingQuery.error.status)
        ? t("tracking.linkInvalid")
        : connection === "offline"
          ? t("tracking.offlineLoadError")
          : t("tracking.loadError");
    return (
      <TrackingPageShell
        incident={headerIncident}
        incidentId={incidentId}
        connection={connection}
        connectionLabel={connectionLabel}
      >
        <ErrorState
          message={message}
          onRetry={() => void trackingQuery.refetch()}
        />
      </TrackingPageShell>
    );
  }

  const visibleCategory = getVisibleCategory(incident, messages, t);
  const locationLabel =
    incident.location_landmark || t("tracking.locationNotProvided");
  const isVerificationRequired = Boolean(incident.requires_verification);
  const eta = responder?.estimated_eta_minutes ?? null;

  return (
    <TrackingPageShell
      incident={{ ...incident, type: visibleCategory, location_landmark: locationLabel }}
      incidentId={incidentId}
      connection={connection}
      connectionLabel={connectionLabel}
      onCancel={() => setIsCancelOpen(true)}
      canCancel={!closed}
    >
      <div className="grid gap-4">
        <StatusTimeline incident={incident} events={trackingQuery.data.events} />
        {connection === "offline" && (
          <div
            role="status"
            className="inline-flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            <Radio aria-hidden="true" className="mt-0.5 shrink-0" size={17} />
            <span>{t("tracking.offlineStaleMessage")}</span>
          </div>
        )}
        {isVerificationRequired && (
          <div
            role="status"
            className="inline-flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 shrink-0" size={17} />
            <span>{t("tracking.verificationNotice")}</span>
          </div>
        )}
        {closed && (
          <div
            role="status"
            className="inline-flex items-start gap-2 rounded-lg border border-border bg-surface p-3 text-sm text-foreground"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 shrink-0 text-success" size={17} />
            <span>{t(`tracking.closedStatuses.${incident.status}`)}</span>
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-[1.2fr_0.9fr]">
          <TrackingMap incident={incident} responder={responder} eta={eta} />
          <div className="grid content-start gap-3">
            <ResponderCard
              responder={responder}
              onChat={scrollToChat}
              onVideo={startVideoCall}
              onCall={showOfficialNumbers}
              isStartingVideo={isStartingVideo}
            />
            <ChatPanel
              messages={messages}
              isSending={isSendingReply}
              onQuickReply={sendQuickReply}
              actionError={actionError}
              actionNotice={actionNotice}
            />
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={isCancelOpen}
        onClose={() => setIsCancelOpen(false)}
        onConfirm={() => void cancelIncident()}
        title={t("tracking.cancelDialogTitle")}
      >
        <p className="text-sm leading-6 text-muted">
          {isCancelling
            ? t("tracking.cancelling")
            : t("tracking.cancelDialogDescription")}
        </p>
      </ConfirmDialog>
    </TrackingPageShell>
  );
}

function TrackingPageShell({
  children,
  incident,
  incidentId,
  connection,
  connectionLabel,
  onCancel,
  canCancel = false,
}) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const statusDescriptions = {
    online: t("tracking.liveUpdatesActive"),
    sent: t("tracking.liveUpdatesActive"),
    offline: t("tracking.offlineDescription"),
    reconnecting: t("tracking.reconnectingDescription"),
    sending: t("tracking.liveUpdatesActive"),
    queued: t("tracking.offlineDescription"),
  };

  return (
    <div className="flex min-h-screen flex-col bg-page text-foreground">
      <a className="skip-link" href="#tracking-main">
        {t("app.skipToContent")}
      </a>
      <TrackingHeader
        incident={incident}
        incidentId={incidentId}
        onCancel={onCancel}
        canCancel={canCancel}
      />
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-8 items-center gap-2 border-b border-border bg-surface px-4 text-[10px] sm:px-6 sm:text-xs"
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${
            connection === "online" || connection === "sent"
              ? "bg-success"
              : "bg-warning"
          }`}
        />
        <span className="font-semibold">{connectionLabel}</span>
        <span className="min-w-0 truncate text-muted">
          {statusDescriptions[connection]}
        </span>
        <time className="ml-auto shrink-0 text-muted">
          {new Date(now).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
      </div>
      <main
        id="tracking-main"
        className="mx-auto w-full max-w-6xl flex-1 px-3 pb-28 pt-4 sm:px-6 md:pb-6"
      >
        {children}
      </main>
      <TrackingFooter />
    </div>
  );
}
