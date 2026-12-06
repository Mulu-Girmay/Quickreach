import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "../components/AuthProvider";
import { useNotifications } from "../components/NotificationSystem";
import { IncidentMap } from "../components/IncidentMap";
import {
  AlertTriangle,
  Phone,
  MessageCircle,
  Video,
  Volume2,
  VolumeX,
  ListChecks,
  Users,
} from "lucide-react";
import { EmergencyChat } from "../components/EmergencyChat";
import { IVRSimulator } from "../components/IVRSimulator";
import { VideoSOSModal } from "../components/VideoSOSModal";
import { cn } from "../lib/utils";
import { apiFetch } from "../lib/api";
import { connectSocket } from "../lib/socket";
import { CurrentIncident } from "./components/CurrentIncident";
import { VolunteerManagementTab } from "./components/VolunteerManagementTab";

const ALERT_SOUND_URL =
  "https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3"; // Urgent Emergency Alarm
const DISPATCH_SOUND_URL =
  "https://assets.mixkit.co/active_storage/sfx/2536/2536-preview.mp3"; // Professional Dispatch "Chirp"

export const DispatcherPage = () => {
  const { user } = useAuth();
  const [incidents, setIncidents] = useState([]);
  const [hospitals, setHospitals] = useState([]);
  const [volunteers, setVolunteers] = useState([]);
  const [activeMainTab, setActiveMainTab] = useState("incidents"); // 'incidents' | 'volunteers'
  const [volunteersLoading, setVolunteersLoading] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isVideoCallOpen, setIsVideoCallOpen] = useState(false);
  const [isIVROpen, setIsIVROpen] = useState(false);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showVolunteers, setShowVolunteers] = useState(true);
  const [ambulanceLocation, setAmbulanceLocation] = useState(null);
  const [hasUnitArrived, setHasUnitArrived] = useState(false);
  const [recommendation, setRecommendation] = useState(null);
  const [volunteerHelpRequests, setVolunteerHelpRequests] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const { addNotification } = useNotifications();
  const [isSoundEnabled, setIsSoundEnabled] = useState(false);
  const [hasUnacknowledgedSOS, setHasUnacknowledgedSOS] = useState(false);
  const [resolvingIncidentId, setResolvingIncidentId] = useState(null);
  const [resolutionOutcome, setResolutionOutcome] = useState("treated");
  const [resolutionNote, setResolutionNote] = useState("");
  const [resolutionBusy, setResolutionBusy] = useState(false);
  const audioRef = useRef(null);
  const dispatchAudioRef = useRef(null);
  const pendingAlertRef = useRef(false); // queued sound when muted
  const lastIncidentIdRef = useRef(null);
  const getIncidentId = (incident) => incident?.id || incident?._id || null;
  const selectedIncidentId = getIncidentId(selectedIncident);
  const videoRoomName = selectedIncidentId
    ? `quickreach-incident-${selectedIncidentId}`
    : "";

  useEffect(() => {
    apiFetch("/api/volunteers/help-requests")
      .then((payload) => setVolunteerHelpRequests(payload.requests || []))
      .catch((error) => console.error("Volunteer help requests load failed:", error.message));
  }, []);

  const getDialablePhone = (value) => {
    const raw = String(value || "").trim();
    if (!raw || raw.toUpperCase().startsWith("USSD")) return null;

    const compact = raw.replace(/[\s\-()]/g, "");
    const plusCount = (compact.match(/\+/g) || []).length;
    if (plusCount > 1 || (compact.includes("+") && !compact.startsWith("+"))) {
      return null;
    }

    const digitsOnly = compact.replace(/\D/g, "");
    if (digitsOnly.length < 7 || digitsOnly.length > 15) return null;
    return compact.startsWith("+") ? `+${digitsOnly}` : digitsOnly;
  };

  const haversineKm = (lat1, lng1, lat2, lng2) => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };

  const getTrackedLocationName = (lat, lng) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null;

    const landmarks = [
      { name: "5 Kilo", lat: 9.0468, lng: 38.7617 },
      { name: "4 Kilo", lat: 9.0372, lng: 38.7615 },
      { name: "Piassa", lat: 9.0356, lng: 38.7512 },
      { name: "Arat Kilo", lat: 9.0406, lng: 38.7612 },
      { name: "Bole", lat: 8.9894, lng: 38.7884 },
      { name: "Meskel Square", lat: 9.0106, lng: 38.7612 },
      { name: "Mexico", lat: 9.0065, lng: 38.7582 },
      { name: "Sarbet", lat: 9.0097, lng: 38.7326 },
      { name: "Kolfe", lat: 9.031, lng: 38.705 },
      { name: "Akaki", lat: 8.875, lng: 38.783 },
      { name: "Arada", lat: 9.03, lng: 38.75 },
    ];

    let nearest = null;
    let nearestKm = Infinity;
    for (const point of landmarks) {
      const km = haversineKm(nLat, nLng, point.lat, point.lng);
      if (km < nearestKm) {
        nearestKm = km;
        nearest = point;
      }
    }

    if (!nearest) return null;
    return nearestKm <= 6 ? nearest.name : "Addis Ababa Area";
  };

  const dialableReporterPhone = getDialablePhone(
    selectedIncident?.reporter_phone,
  );

  const getNearestHospital = (lat, lng) => {
    const nLat = Number(lat);
    const nLng = Number(lng);
    if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return null;

    const candidates = hospitals.filter((h) => {
      if (h.is_active === undefined || h.is_active === null) return true;
      return !!h.is_active;
    });
    if (candidates.length === 0) return null;

    let nearest = null;
    let nearestKm = Infinity;
    for (const h of candidates) {
      const hLat = Number(h.lat);
      const hLng = Number(h.lng);
      if (!Number.isFinite(hLat) || !Number.isFinite(hLng)) continue;
      const km = haversineKm(nLat, nLng, hLat, hLng);
      if (km < nearestKm) {
        nearestKm = km;
        nearest = h;
      }
    }
    if (!nearest) return null;
    return { hospital: nearest, distanceKm: nearestKm };
  };

  useEffect(() => {
    if (selectedIncident?.status === "Dispatched") {
      setHasUnitArrived(false);
      const hospitalCoord = [9.03, 38.74];
      const targetCoord = [selectedIncident.lat, selectedIncident.lng];
      let step = 0;
      const totalSteps = 100;

      const interval = setInterval(() => {
        if (step >= totalSteps) {
          setAmbulanceLocation(targetCoord);
          setHasUnitArrived(true);
          clearInterval(interval);
          return;
        }
        step++;
        const currentLat =
          hospitalCoord[0] +
          (targetCoord[0] - hospitalCoord[0]) * (step / totalSteps);
        const currentLng =
          hospitalCoord[1] +
          (targetCoord[1] - hospitalCoord[1]) * (step / totalSteps);
        setAmbulanceLocation([currentLat, currentLng]);
      }, 100);

      return () => clearInterval(interval);
    } else {
      setAmbulanceLocation(null);
      setHasUnitArrived(false);
    }
  }, [selectedIncidentId, selectedIncident?.status]);

  useEffect(() => {
    const loadAssist = async () => {
      if (!selectedIncidentId) {
        setRecommendation(null);
        setTimeline([]);
        return;
      }
      try {
        const rec = await apiFetch(
          `/api/incidents/${selectedIncidentId}/recommendation`,
        );
        setRecommendation(rec.recommendation || null);
      } catch (error) {
        console.error("Decision assist load failed:", error.message);
      }

      try {
        const tl = await apiFetch(
          `/api/incidents/${selectedIncidentId}/timeline`,
        );
        setTimeline(tl.timeline || []);
      } catch (error) {
        console.error("Timeline load failed:", error.message);
        setTimeline([]);
      }
    };
    loadAssist();
  }, [selectedIncidentId]);

  useEffect(() => {
    fetchIncidents(false);
    fetchHospitals();
    fetchVolunteers();

    const socket = connectSocket();
    const refreshIncidents = (incidentUpdate) => {
      fetchIncidents(true);
      if (incidentUpdate?.assigned_volunteer_name && incidentUpdate.status === "Dispatched") {
        addNotification({
          type: "success",
          title: "Volunteer accepted incident",
          message: `${incidentUpdate.assigned_volunteer_name} accepted the ${incidentUpdate.type || "emergency"} incident and is en route.`,
        });
      }
    };
    const refreshVolunteerList = () => fetchVolunteers();
    const handleVolunteerHelp = (request) => {
      if (!request?.volunteer_id || !Number.isFinite(Number(request.lat)) || !Number.isFinite(Number(request.lng))) return;
      setVolunteerHelpRequests((current) => [request, ...current.filter((item) => item.volunteer_id !== request.volunteer_id)].slice(0, 5));
      playAlert();
      addNotification({
        type: "error",
        title: "Volunteer needs help",
        message: `${request.volunteer_name || "A volunteer"} requested assistance. Check the live location banner.`,
      });
    };

    // Reset audio context if frozen
    const handleInteraction = () => {
      audioRef.current?.load();
      window.removeEventListener("click", handleInteraction);
    };
    window.addEventListener("click", handleInteraction);

    socket.on("new-incident", refreshIncidents);
    socket.on("incident-updated", refreshIncidents);
    socket.on("volunteer-updated", refreshVolunteerList);
    socket.on("volunteer-help-requested", handleVolunteerHelp);

    return () => {
      window.removeEventListener("click", handleInteraction);
      socket.off("new-incident", refreshIncidents);
      socket.off("incident-updated", refreshIncidents);
      socket.off("volunteer-updated", refreshVolunteerList);
      socket.off("volunteer-help-requested", handleVolunteerHelp);
    };
  }, []);

  const fetchIncidents = async (notifyOnNew = false) => {
    try {
      const payload = await apiFetch("/api/incidents");
      const nextIncidents = payload.incidents || [];
      const newestIncident = nextIncidents[0] || null;
      const newestIncidentId = getIncidentId(newestIncident);

      if (
        notifyOnNew &&
        newestIncidentId &&
        lastIncidentIdRef.current &&
        newestIncidentId !== lastIncidentIdRef.current
      ) {
        playAlert();
        addNotification({
          type: "error",
          title: "NEW EMERGENCY",
          message: `Priority ${newestIncident.type} alert from ${newestIncident.reporter_phone || "Unknown"}`,
        });
      }

      lastIncidentIdRef.current = newestIncidentId || null;
      setIncidents(nextIncidents);
      if (selectedIncidentId) {
        const refreshedSelected = nextIncidents.find(
          (incident) => getIncidentId(incident) === selectedIncidentId,
        );
        if (refreshedSelected) {
          setSelectedIncident(refreshedSelected);
        }
      }
    } catch (error) {
      console.error("Fetch incidents failed:", error.message);
    }
  };

  const fetchVolunteers = async () => {
    try {
      setVolunteersLoading(true);
      const payload = await apiFetch("/api/volunteers");
      setVolunteers(payload.volunteers || []);
    } catch (error) {
      console.error("Fetch volunteers failed:", error.message);
    } finally {
      setVolunteersLoading(false);
    }
  };

  const updateVolunteerApproval = async (id, approval_status) => {
    try {
      const res = await apiFetch(`/api/volunteers/${id}/approval`, {
        method: "PATCH",
        body: { approval_status },
      });
      setVolunteers((prev) =>
        prev.map((v) =>
          v._id === id
            ? {
                ...v,
                approval_status,
                is_online: approval_status === "approved" ? v.is_online : false,
              }
            : v,
        ),
      );
      addNotification({
        type: "success",
        title: "Volunteer Updated",
        message: `Status updated to ${approval_status} for ${res.volunteer?.name || "volunteer"}.`,
      });
    } catch (error) {
      console.error("Update volunteer approval failed:", error.message);
      addNotification({
        type: "error",
        title: "Update Failed",
        message: error.message || "Could not update volunteer approval.",
      });
    }
  };

  const fetchHospitals = async () => {
    try {
      const payload = await apiFetch("/api/hospitals");
      setHospitals(payload.hospitals || []);
    } catch (error) {
      console.error("Fetch hospitals failed:", error.message);
    }
  };

  const toggleSound = () => {
    if (!isSoundEnabled) {
      // Unlock the audio context by playing the dispatch chirp briefly
      const playPromise = dispatchAudioRef.current.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsSoundEnabled(true);
            dispatchAudioRef.current.pause();
            dispatchAudioRef.current.currentTime = 0;

            // If an SOS arrived while muted, play the queued alert now
            if (pendingAlertRef.current && audioRef.current) {
              pendingAlertRef.current = false;
              setHasUnacknowledgedSOS(false);
              audioRef.current.currentTime = 0;
              audioRef.current
                .play()
                .catch((e) => console.log("Queued alert play failed:", e));
              addNotification({
                type: "error",
                title: "🚨 MISSED SOS ALERT",
                message:
                  "An SOS was received while audio was muted — playing now!",
              });
            } else {
              addNotification({
                type: "success",
                title: "Audio Enabled",
                message: "System alerts are now active.",
              });
            }
          })
          .catch((error) => {
            console.error("Audio enable failed:", error);
            addNotification({
              type: "error",
              title: "Audio Error",
              message: "Could not enable audio. Check browser permissions.",
            });
          });
      }
    } else {
      setIsSoundEnabled(false);
      pendingAlertRef.current = false;
      setHasUnacknowledgedSOS(false);
    }
  };

  const playAlert = () => {
    if (isSoundEnabled && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current
        .play()
        .catch((e) => console.log("Audio play failed:", e));
    } else if (!isSoundEnabled) {
      // Queue the alert — show nudge UI so dispatcher knows they missed a sound
      pendingAlertRef.current = true;
      setHasUnacknowledgedSOS(true);
    }
  };

  const playDispatch = () => {
    if (isSoundEnabled && dispatchAudioRef.current) {
      dispatchAudioRef.current.currentTime = 0;
      dispatchAudioRef.current
        .play()
        .catch((e) => console.log("Audio play failed:", e));
    }
  };

  const updateStatus = async (id, status, extraBody = {}) => {
    try {
      await apiFetch(`/api/incidents/${id}/status`, {
        method: "PATCH",
        body: { status, ...extraBody },
      });
      if (status === "Dispatched") playDispatch();
      if (selectedIncidentId === id) {
        setSelectedIncident((prev) => ({ ...prev, status }));
      }
      fetchIncidents();
      return true;
    } catch (error) {
      console.error("Status update failed:", error.message);
      addNotification({
        type: "error",
        title: "Action Failed",
        message: error.message || "Could not update status.",
      });
      return false;
    }
  };

  const handleResolveSubmit = async (event) => {
    event.preventDefault();
    if (!resolvingIncidentId || !resolutionNote.trim()) return;
    setResolutionBusy(true);
    try {
      const ok = await updateStatus(resolvingIncidentId, "Resolved", {
        outcome: resolutionOutcome,
        note: resolutionNote.trim(),
      });
      if (ok) {
        setResolvingIncidentId(null);
        setResolutionOutcome("treated");
        setResolutionNote("");
      }
    } finally {
      setResolutionBusy(false);
    }
  };

  const activeIncidents = [...incidents]
    .filter((inc) => inc.status !== "Resolved")
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 5);

  const resolvedHistory = [...incidents]
    .filter((inc) => inc.status === "Resolved")
    .sort((a, b) => {
      const aTime = new Date(a.updated_at || a.created_at);
      const bTime = new Date(b.updated_at || b.created_at);
      return bTime - aTime;
    })
    .slice(0, 5);

  return (
    <div className="flex min-h-[calc(100dvh-7.5rem)] flex-1 flex-col overflow-hidden rounded-xl border border-border bg-page text-foreground">
      {volunteerHelpRequests.length > 0 && <section aria-live="assertive" className="fixed inset-x-3 top-3 z-[1200] mx-auto max-w-2xl space-y-2">
        {volunteerHelpRequests.map((request) => <article key={request.request_id || `${request.volunteer_id}-${request.created_at}`} className="flex items-center justify-between gap-3 rounded-xl border border-alert/50 bg-[var(--color-danger-bg)] p-4 text-[var(--color-danger-text)] shadow-2xl">
          <div><p className="font-bold">Volunteer needs help: {request.volunteer_name}</p><p className="text-xs opacity-90">Location: {Number(request.lat).toFixed(5)}, {Number(request.lng).toFixed(5)}</p></div>
          <div className="flex shrink-0 items-center gap-2"><a href={`https://www.google.com/maps?q=${request.lat},${request.lng}`} target="_blank" rel="noreferrer" className="rounded-lg bg-page px-3 py-2 text-xs font-bold text-foreground border border-border">Open map</a><button aria-label="Resolve help request" onClick={async () => { if (request.request_id) await apiFetch(`/api/volunteers/help-requests/${request.request_id}`, { method: "PATCH", body: { status: "resolved" } }); setVolunteerHelpRequests((items) => items.filter((item) => item !== request)); }} className="rounded-lg border border-current/30 px-3 py-2 text-xs font-semibold">Resolved</button></div>
        </article>)}
      </section>}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Tab Switcher */}
        <header className="flex flex-wrap min-h-12 items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2 shrink-0 z-30">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="mr-1 flex min-w-0 items-center gap-2">
              <span className="max-w-[140px] truncate text-xs font-bold text-foreground sm:max-w-none sm:text-sm">{user?.agency_name || "Agency operations"}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-1 text-[10px] font-semibold text-success"><span className="h-1.5 w-1.5 rounded-full bg-success" />Connected</span>
            </div>
            <button
              onClick={() => setActiveMainTab("incidents")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all",
                activeMainTab === "incidents"
                  ? "bg-accent text-white"
                  : "text-muted hover:bg-border/60 hover:text-foreground",
              )}
            >
              <ListChecks className="h-4 w-4" />
              <span>Incident queue</span>
              {activeIncidents.length > 0 && (
                <span className="rounded-full bg-alert px-2 py-0.5 text-[10px] font-black text-white">
                  {activeIncidents.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveMainTab("volunteers")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all",
                activeMainTab === "volunteers"
                  ? "bg-accent text-white"
                  : "text-muted hover:bg-border/60 hover:text-foreground",
              )}
            >
              <Users className="h-4 w-4" />
              <span>Volunteer approvals</span>
              <span className="rounded-full bg-border px-2 py-0.5 text-[10px] font-black text-foreground">
                {volunteers.length}
              </span>
              {volunteers.filter((v) => v.approval_status === "pending").length >
                0 && (
                <span className="rounded-full bg-warning/20 px-2 py-0.5 text-[10px] font-black text-warning border border-warning/30">
                  {
                    volunteers.filter((v) => v.approval_status === "pending")
                      .length
                  }{" "}
                  pending
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-muted">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
              </span>
              <span>
                {volunteers.filter((v) => v.is_online).length} online
              </span>
            </div>
            <button
              type="button"
              onClick={toggleSound}
              aria-label={isSoundEnabled ? "Mute incident alerts" : "Enable incident alert sound"}
              title={isSoundEnabled ? "Mute incident alerts" : "Enable incident alert sound"}
              className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold", hasUnacknowledgedSOS && !isSoundEnabled ? "border-alert bg-[var(--color-danger-bg)] text-[var(--color-danger-text)]" : "border-border bg-page text-foreground hover:bg-surface")}
            >
              {isSoundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span className="hidden sm:inline">{isSoundEnabled ? "Sound on" : "Sound off"}</span>
              {hasUnacknowledgedSOS && !isSoundEnabled && <span className="h-2 w-2 animate-pulse rounded-full bg-alert" />}
            </button>
          </div>
        </header>

        {activeMainTab === "volunteers" ? (
          <div className="flex-1 p-4 md:p-6">
            <VolunteerManagementTab
              volunteers={volunteers}
              onUpdateApproval={updateVolunteerApproval}
              onRefresh={fetchVolunteers}
              loading={volunteersLoading}
              onLocateOnMap={(_volunteer) => {
                setActiveMainTab("incidents");
              }}
              onSelectIncident={(incident) => {
                setActiveMainTab("incidents");
                setSelectedIncident(incident);
              }}
            />
          </div>
        ) : (
          <div className="relative flex flex-1 flex-col lg:min-h-[calc(100dvh-11rem)] lg:flex-row">
            {/* Sidebar - Incident List */}
            <aside
              className={cn(
                "flex w-full shrink-0 flex-col border-b border-border bg-page lg:w-[260px] lg:min-w-[260px] lg:border-b-0 lg:border-r z-20",
                selectedIncident && "hidden lg:flex",
              )}
            >
              <CurrentIncident
                incidents={activeIncidents}
                selectedIncidentId={selectedIncidentId}
                onSelect={setSelectedIncident}
                onActivate={(id) => updateStatus(id, "Dispatched")}
                getIncidentId={getIncidentId}
                getLocationName={getTrackedLocationName}
              />
            </aside>

        <main className="relative flex min-h-[420px] min-w-0 flex-1 flex-col lg:flex-row">
        {selectedIncident && (
          <header className="relative z-[500] flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 sm:px-6 lg:hidden">
            <div className="flex min-w-0 items-center gap-3">
              <div className="rounded-xl bg-alert p-2 shrink-0"><AlertTriangle className="h-5 w-5 text-white" /></div>
              <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[0.25em] text-alert">Selected incident</p><h1 className="truncate text-lg font-black text-foreground sm:text-xl">{selectedIncident.type} emergency</h1><p className="truncate text-xs text-muted">{selectedIncident.reporter_phone} · {selectedIncident.status}</p></div>
            </div>
            <button onClick={() => setSelectedIncident(null)} className="shrink-0 rounded-xl border border-border bg-page px-3 py-2 text-xs font-bold text-foreground hover:bg-alert hover:text-white">Back to incidents</button>
          </header>
        )}
        <div className="relative min-h-[340px] min-w-0 flex-1 bg-page">
          <IncidentMap
            userLocation={
              selectedIncident
                ? [selectedIncident.lat, selectedIncident.lng]
                : null
            }
            ambulanceLocation={ambulanceLocation}
            allIncidents={incidents}
            showHeatmap={showHeatmap}
            volunteers={volunteers}
            showVolunteers={showVolunteers}
            nearestHospital={
              selectedIncident
                ? getNearestHospital(selectedIncident.lat, selectedIncident.lng)
                    ?.hospital || null
                : null
            }
            className={cn("h-[48vh] min-h-[300px] w-full rounded-none border-0 shadow-none sm:h-[55vh] lg:h-full", !selectedIncident && "hidden")}
          />

          {!selectedIncident && (
            <div className="h-full overflow-y-auto bg-page p-4 sm:p-6">
              <div className="mx-auto max-w-2xl">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
                  <div><p className="text-[10px] font-black uppercase tracking-[0.3em] text-muted">Incident records</p><h2 className="mt-1 text-xl font-black text-foreground">Resolved history</h2></div>
                  <span className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-bold text-muted">{resolvedHistory.length} resolved</span>
                </div>
                {resolvedHistory.length === 0 ? <div className="rounded-xl border border-border bg-surface p-8 text-center text-xs text-muted">No resolved incidents yet. Select an active incident from the queue to view map and dispatch controls.</div> : <div className="space-y-2">{resolvedHistory.map((incident) => { const incidentId = getIncidentId(incident); return <button key={incidentId} onClick={() => setSelectedIncident(incident)} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 text-left hover:border-accent"><div><p className="text-sm font-bold text-foreground">{incident.reporter_phone}</p><p className="mt-1 text-[10px] uppercase tracking-widest text-muted">{incident.type} · Resolved</p></div><span className="shrink-0 text-[11px] text-muted">{new Date(incident.updated_at || incident.created_at).toLocaleString()}</span></button>; })}</div>}
              </div>
            </div>
          )}

          {selectedIncident && <div className="absolute top-4 right-4 z-[400] hidden sm:flex flex-col gap-2">
            <button
              onClick={() => setShowHeatmap(!showHeatmap)}
              className={cn(
                "px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-md backdrop-blur-md w-44 text-left flex justify-between items-center",
                showHeatmap
                  ? "bg-alert text-white border-alert"
                  : "bg-page/95 text-foreground border-border",
              )}
            >
              <span>Density Heatmap</span>
              <div
                className={cn(
                  "w-2 h-2 rounded-full",
                  showHeatmap ? "bg-white animate-pulse" : "bg-muted",
                )}
              />
            </button>

            <button
              onClick={() => setShowVolunteers(!showVolunteers)}
              className={cn(
                "px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-md backdrop-blur-md w-44 text-left flex justify-between items-center",
                showVolunteers
                  ? "bg-alert text-white border-alert"
                  : "bg-page/95 text-foreground border-border",
              )}
            >
              <span>Volunteer Network</span>
              <div
                className={cn(
                  "w-2 h-2 rounded-full",
                  showVolunteers ? "bg-white animate-pulse" : "bg-muted",
                )}
              />
            </button>
          </div>}

          <EmergencyChat
            incidentId={selectedIncidentId}
            senderType="dispatcher"
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
          />
        </div>

        {selectedIncident && (
          <div className="z-30 w-full shrink-0 overflow-y-auto border-t border-border bg-surface p-4 lg:w-[340px] xl:w-[360px] lg:border-l lg:border-t-0">
            <div className="flex flex-col items-stretch gap-3">
              <div>
                <div className="mb-4 flex items-center gap-3">
                  <div className="h-9 w-1.5 shrink-0 rounded-full bg-alert"></div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-black uppercase tracking-tight text-foreground">
                      Emergency Profile
                    </h2>
                    <p className="text-[11px] font-medium text-muted">
                      Live Telemetry & Geodata
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      label: "Incident ID",
                      val: `#${String(selectedIncidentId || "N/A").slice(0, 8)}`,
                      color: "text-foreground",
                    },
                    {
                      label: "Priority",
                      val: selectedIncident.triage_score || "N/A",
                      color: "text-alert",
                    },
                    {
                      label: "Status",
                      val: selectedIncident.status,
                      color: "text-alert",
                      span: "col-span-2",
                    },
                    {
                      label: "Telemetry",
                      val: Number.isFinite(Number(selectedIncident.lat)) && Number.isFinite(Number(selectedIncident.lng))
                        ? `${Number(selectedIncident.lat).toFixed(6)}, ${Number(selectedIncident.lng).toFixed(6)}`
                        : selectedIncident.location_landmark || "Location unconfirmed",
                      color: "text-muted text-xs",
                      span: "col-span-2",
                    },
                  ].map((stat, i) => (
                    <div
                      key={i}
                      className={cn("rounded-xl border border-border bg-page p-3", stat.span)}
                    >
                      <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                        {stat.label}
                      </p>
                      <p
                        className={cn(
                          "break-words text-sm font-bold tracking-tight",
                          stat.color,
                        )}
                      >
                        {stat.val}
                      </p>
                    </div>
                  ))}
                </div>
                {selectedIncident.sla_due_at && (
                  <p className="text-xs text-alert mt-3 font-bold">
                    SLA Due:{" "}
                    {new Date(selectedIncident.sla_due_at).toLocaleTimeString()}
                  </p>
                )}

                {selectedIncident.offline_created && (
                  <p className="mt-3 inline-flex items-center rounded-full border border-alert/30 bg-[var(--color-danger-bg)] px-3 py-1 text-[10px] font-black uppercase tracking-widest text-[var(--color-danger-text)]">
                    Delayed report
                  </p>
                )}
                {recommendation && (
                  <div className="mt-3 rounded-xl border border-border bg-page p-3.5">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted">
                      Decision Assist
                    </p>
                    {recommendation.hospital_name ===
                    "No hospital available" ? (
                      <p className="text-xs text-warning font-bold">
                        No hospital data on file yet. Add facilities under system
                        settings to enable routing recommendations.
                      </p>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-foreground">
                          {recommendation.hospital_name}
                        </p>
                        <p className="text-xs text-muted">
                          ETA: {recommendation.eta_minutes} min
                        </p>
                        <p className="text-xs text-muted">
                          Capacity confidence:{" "}
                          {(recommendation.capacity_confidence * 100).toFixed(
                            0,
                          )}
                          %
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex w-full flex-col justify-center gap-3">
                <div className="grid grid-cols-3 gap-2">
                  {dialableReporterPhone ? (
                    <button
                      className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-2 py-2 text-xs font-bold text-white transition-all hover:opacity-90"
                      onClick={() =>
                        window.open(`tel:${dialableReporterPhone}`)
                      }
                    >
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span>CALL</span>
                    </button>
                  ) : (
                    <div className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-page px-2 py-2 text-[11px] font-bold text-muted">
                      <Phone className="h-3.5 w-3.5 shrink-0" />
                      <span>NO PHONE</span>
                    </div>
                  )}

                  <button
                    className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-alert/30 bg-[var(--color-danger-bg)] px-2 py-2 text-xs font-bold text-alert transition-all hover:opacity-90"
                    onClick={() => setIsChatOpen(true)}
                    title="Open incident chat"
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>CHAT</span>
                  </button>

                  <button
                    className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-alert/30 bg-[var(--color-danger-bg)] px-2 py-2 text-xs font-bold text-alert transition-all hover:opacity-90"
                    onClick={() => setIsVideoCallOpen(true)}
                    title="Start live video call for this incident"
                  >
                    <Video className="h-3.5 w-3.5 shrink-0" />
                    <span>VIDEO</span>
                  </button>
                </div>

                {dialableReporterPhone && (
                  <div className="text-xs text-muted mt-1 text-center break-words">
                    {dialableReporterPhone}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {selectedIncident.status !== "Resolved" && (
                    <>
                      {selectedIncident.status === "Dispatched" && (
                        <div className="col-span-2 rounded-xl border border-alert/30 bg-[var(--color-danger-bg)] px-3 py-2 text-center">
                          <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--color-danger-text)]">
                            {hasUnitArrived
                              ? "Unit Arrived At Incident Site"
                              : "Unit En Route To Incident"}
                          </p>
                        </div>
                      )}
                      <button
                        className="min-h-10 rounded-xl bg-alert px-2 py-2 text-[11px] font-bold text-white transition-all hover:bg-alert-hover disabled:cursor-not-allowed disabled:opacity-50"
                        onClick={() =>
                          updateStatus(selectedIncidentId, "Dispatched")
                        }
                        disabled={!["Pending", "Acknowledged"].includes(selectedIncident.status)}
                      >
                        {["Dispatched", "En route", "On scene"].includes(selectedIncident.status)
                          ? "DISPATCHED"
                          : "ACTIVATE & DISPATCH"}
                      </button>
                      <button
                        className="min-h-10 rounded-xl border border-border bg-page px-2 py-2 text-[11px] font-bold text-foreground transition-all hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
                        onClick={() => {
                          setResolvingIncidentId(selectedIncidentId);
                          setResolutionOutcome("treated");
                          setResolutionNote("");
                        }}
                        disabled={!["Dispatched", "En route", "On scene"].includes(selectedIncident.status)}
                        title={
                          !["Dispatched", "En route", "On scene"].includes(selectedIncident.status)
                            ? "Dispatch a responder before resolving this incident"
                            : undefined
                        }
                      >
                        RESOLVE
                      </button>
                    </>
                  )}
                  {selectedIncident.status === "Resolved" && (
                    <div className="col-span-2 rounded-xl border border-border bg-page p-3 text-center">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-muted">
                        Incident Closed
                      </p>
                    </div>
                  )}
                </div>

                <div className="max-h-36 overflow-y-auto rounded-xl border border-border bg-page p-3">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted">
                    Incident Timeline
                  </p>
                  {timeline.length === 0 ? (
                    <p className="text-xs text-muted">
                      No timeline events yet.
                    </p>
                  ) : (
                    timeline
                      .slice(-5)
                      .reverse()
                      .map((evt, idx) => (
                        <div
                          key={
                            evt.id ||
                            evt._id ||
                            `${evt.created_at || ""}-${idx}`
                          }
                          className="mb-2 last:mb-0"
                        >
                          <p className="text-xs font-semibold text-foreground break-words">
                            {evt.event_type}
                          </p>
                          <p className="text-[10px] text-muted">
                            {new Date(evt.created_at).toLocaleTimeString()}
                          </p>
                        </div>
                      ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
          </div>
        )}
      </div>
      <IVRSimulator isOpen={isIVROpen} onClose={() => setIsIVROpen(false)} />
      {resolvingIncidentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleResolveSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-page p-6 text-foreground shadow-2xl"
          >
            <h3 className="text-base font-bold">Resolve incident</h3>
            <label className="grid gap-1 text-xs font-semibold">
              Outcome
              <select
                value={resolutionOutcome}
                onChange={(event) => setResolutionOutcome(event.target.value)}
                className="min-h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
              >
                <option value="treated">Treated on scene</option>
                <option value="transported">Transported to facility</option>
                <option value="referred">Referred to partner agency</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold">
              Resolution note
              <textarea
                required
                rows={3}
                value={resolutionNote}
                onChange={(event) => setResolutionNote(event.target.value)}
                placeholder="Summarize the outcome and responder action..."
                className="rounded-lg border border-border bg-surface p-3 text-sm text-foreground"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolvingIncidentId(null)}
                className="min-h-10 rounded-lg border border-border px-4 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resolutionBusy || !resolutionNote.trim()}
                className="min-h-10 rounded-lg bg-alert px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                {resolutionBusy ? "Saving..." : "Confirm resolution"}
              </button>
            </div>
          </form>
        </div>
      )}
      {isVideoCallOpen && (
        <VideoSOSModal
          onClose={() => setIsVideoCallOpen(false)}
          roomName={videoRoomName}
          displayName="Dispatcher"
        />
      )}

      <audio ref={audioRef} src={ALERT_SOUND_URL} preload="auto" />
      <audio ref={dispatchAudioRef} src={DISPATCH_SOUND_URL} preload="auto" />
    </div>
  );
};
