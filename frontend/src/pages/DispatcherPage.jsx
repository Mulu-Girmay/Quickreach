import React, { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../components/AuthProvider";
import { useNotifications } from "../components/NotificationSystem";
import { IncidentMap } from "../components/IncidentMap";
import {
  AlertTriangle,
  Clock,
  MapPin,
  Phone,
  CheckCircle,
  Play,
  Bell,
  MessageCircle,
  Video,
  Languages,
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {volunteerHelpRequests.length > 0 && <section aria-live="assertive" className="fixed inset-x-3 top-3 z-[1200] mx-auto max-w-2xl space-y-2">
        {volunteerHelpRequests.map((request) => <article key={request.request_id || `${request.volunteer_id}-${request.created_at}`} className="flex items-center justify-between gap-3 rounded-xl border border-alert/50 bg-alert/20 p-4 text-staff-foreground shadow-2xl">
          <div><p className="font-bold">Volunteer needs help: {request.volunteer_name}</p><p className="text-xs text-alert/90">Location: {Number(request.lat).toFixed(5)}, {Number(request.lng).toFixed(5)}</p></div>
          <div className="flex shrink-0 items-center gap-2"><a href={`https://www.google.com/maps?q=${request.lat},${request.lng}`} target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-red-950">Open map</a><button aria-label="Resolve help request" onClick={async () => { if (request.request_id) await apiFetch(`/api/volunteers/help-requests/${request.request_id}`, { method: "PATCH", body: { status: "resolved" } }); setVolunteerHelpRequests((items) => items.filter((item) => item !== request)); }} className="rounded-lg border border-white/30 px-3 py-2 text-xs">Resolved</button></div>
        </article>)}
      </section>}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Tab Switcher */}
        <header className="flex min-h-12 items-center justify-between gap-2 border-b border-staff-border bg-staff-surface px-3 py-1.5 shrink-0 z-30">
          <div className="flex min-w-0 items-center gap-2">
            <div className="mr-1 flex min-w-0 items-center gap-2">
              <span className="max-w-[110px] truncate text-xs font-bold text-staff-foreground sm:max-w-none sm:text-sm">{user?.agency_name || "Health Agency"}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-1 text-[9px] font-semibold text-success"><span className="h-1.5 w-1.5 rounded-full bg-success" />Connected</span>
            </div>
            <button
              onClick={() => setActiveMainTab("incidents")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] font-semibold transition-all",
                activeMainTab === "incidents"
                  ? "bg-blue-700 text-white"
                  : "text-staff-muted hover:bg-staff-border hover:text-staff-foreground",
              )}
            >
              <ListChecks className="h-4 w-4" />
              <span>Incident queue</span>
              {activeIncidents.length > 0 && (
                <span className="rounded-full bg-red-800 px-2 py-0.5 text-[10px] font-black">
                  {activeIncidents.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveMainTab("volunteers")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] font-semibold transition-all",
                activeMainTab === "volunteers"
                  ? "bg-blue-700 text-white"
                  : "text-staff-muted hover:bg-staff-border hover:text-staff-foreground",
              )}
            >
              <Users className="h-4 w-4" />
              <span>Volunteer approvals</span>
              <span className="rounded-full bg-staff-border px-2 py-0.5 text-[10px] font-black text-staff-foreground/80">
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
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-staff-muted">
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
              className={cn("inline-flex min-h-9 items-center gap-2 rounded-lg border px-2.5 text-xs font-semibold", hasUnacknowledgedSOS && !isSoundEnabled ? "border-red-500 bg-alert/20 text-alert/90" : "border-staff-border bg-staff-surface text-staff-foreground hover:bg-staff-border")}
            >
              {isSoundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span className="hidden sm:inline">{isSoundEnabled ? "Sound on" : "Sound off"}</span>
              {hasUnacknowledgedSOS && !isSoundEnabled && <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />}
            </button>
          </div>
        </header>

        {activeMainTab === "volunteers" ? (
          <div className="flex-1 overflow-hidden">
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
          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden relative">
            {/* Sidebar - Incident List */}
            <aside
              className={cn(
                "w-full lg:w-[196px] lg:min-w-[196px] max-h-[52vh] lg:max-h-none bg-staff-page border-r border-staff-border flex flex-col z-20",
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
        <header className="hidden p-5 sm:p-8 border-b border-staff-border bg-transparent">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-2xl font-black text-staff-foreground flex items-center gap-2 tracking-tighter">
              <div className="bg-alert p-1.5 rounded-lg shadow-lg shadow-alert/20">
                <Bell className="text-staff-foreground w-5 h-5 fill-current" />
              </div>
              QUICKREACH <span className="text-alert">HQ</span>
            </h1>
            {/* Sound toggle — glows red + pulses when an SOS arrived while muted */}
            <div className="relative ml-2 hidden">
              {hasUnacknowledgedSOS && (
                <span className="absolute -inset-1.5 rounded-xl bg-alert animate-ping opacity-60 pointer-events-none" />
              )}
              <button
                onClick={toggleSound}
                className={cn(
                  "relative bg-staff-border p-1.5 rounded-lg border hover:bg-staff-border transition-colors group",
                  isSoundEnabled
                    ? "border-alert/30"
                    : hasUnacknowledgedSOS
                      ? "border-red-500 shadow-[0_0_12px_rgba(239,68,68,0.6)]"
                      : "border-alert/30",
                )}
                title={
                  isSoundEnabled
                    ? "Mute Alerts"
                    : hasUnacknowledgedSOS
                      ? "⚠️ SOS received — Click to enable sound!"
                      : "Enable Sound Alerts"
                }
              >
                {isSoundEnabled ? (
                  <Volume2 className="w-5 h-5 text-alert" />
                ) : (
                  <VolumeX
                    className={cn(
                      "w-5 h-5",
                      hasUnacknowledgedSOS
                        ? "text-alert animate-pulse"
                        : "text-alert",
                    )}
                  />
                )}
              </button>
            </div>
          </div>

          {/* Missed-SOS nudge banner */}
          {hasUnacknowledgedSOS && (
            <div className="mt-3 flex items-center gap-2 bg-alert/15 border border-red-500/40 rounded-xl px-3 py-2 animate-pulse">
              <Bell className="w-3.5 h-3.5 text-alert fill-red-400 shrink-0" />
              <p className="text-[10px] font-black text-alert uppercase tracking-wider flex-1">
                SOS received — Enable sound to hear alerts
              </p>
              <button
                onClick={() => {
                  pendingAlertRef.current = false;
                  setHasUnacknowledgedSOS(false);
                }}
                className="text-alert text-[9px] font-black uppercase tracking-widest hover:text-alert/80 ml-1"
              >
                Dismiss
              </button>
            </div>
          )}
          
         
        </header>

        <div className="!hidden flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
          {activeIncidents.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 opacity-20">
              <Clock className="w-12 h-12 text-staff-muted mb-2" />
              <p className="font-black uppercase tracking-widest text-[10px] text-staff-muted text-center">
                No Active Signals
              </p>
            </div>
          )}

          {activeIncidents.map((incident) =>
            (() => {
              const incidentId = getIncidentId(incident);
              const nearestHospital = getNearestHospital(
                incident.lat,
                incident.lng,
              );
              const hosp = nearestHospital?.hospital || null;
              const currentCap = Number(hosp?.available_beds || 0);
              const maxCap = Number(hosp?.capacity || 0);
              const full = maxCap > 0 && currentCap >= maxCap;
              return (
                <div
                  key={incidentId}
                  onClick={() => setSelectedIncident(incident)}
                  className={cn(
                    "p-3 rounded-2xl border-2 transition-all duration-300 cursor-pointer group",
                    selectedIncidentId === incidentId
                      ? "bg-staff-foreground border-staff-foreground text-staff-page shadow-[0_0_30px_rgba(232,234,237,0.1)] scale-[0.98]"
                      : "bg-staff-border/40 border-staff-border text-staff-muted hover:border-staff-border hover:bg-staff-border",
                    incident.status === "Pending" &&
                      selectedIncidentId !== incidentId &&
                      "border-alert/30 bg-alert/5",
                  )}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span
                      className={cn(
                        "text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest border",
                        incident.type === "Fire"
                          ? "bg-alert/10 border-alert/20 text-alert"
                          : "bg-alert/10 border-alert/20 text-alert",
                        selectedIncidentId === incidentId &&
                          "bg-staff-surface text-staff-foreground border-staff-border",
                      )}
                    >
                      {incident.type}
                    </span>
                    <span className="text-[10px] font-bold opacity-60 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(incident.created_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  {incident.offline_created && (
                    <div className="mb-3 inline-flex items-center rounded-full border border-alert/30 bg-alert/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-alert/80">
                      Delayed report
                    </div>
                  )}

                  <div className="mb-2">
                    <h3
                      className={cn(
                        "text-base font-black tracking-tight",
                        selectedIncidentId === incidentId
                          ? "text-staff-page"
                          : "text-staff-foreground",
                      )}
                    >
                      {incident.reporter_phone}
                    </h3>
                  </div>

                  <div className="flex items-center justify-between">
                    <div
                      className={cn(
                        "text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-tighter",
                        incident.status === "Pending"
                          ? "text-alert bg-alert/10 animate-pulse"
                          : "text-alert bg-alert/10",
                      )}
                    >
                      {incident.status}
                    </div>
                    <div className="flex gap-2">
                      <div className="text-[9px] font-black uppercase tracking-widest text-alert/80 flex items-center gap-1 bg-staff-surface/90 border border-alert/30 px-2 py-1 rounded-lg">
                        <MapPin className="w-3 h-3 text-alert/80" />
                        {Number.isFinite(Number(incident.lat)) &&
                        Number.isFinite(Number(incident.lng))
                          ? getTrackedLocationName(
                              incident.lat,
                              incident.lng,
                            ) ||
                            `${Number(incident.lat).toFixed(4)}, ${Number(incident.lng).toFixed(4)}`
                          : "Location N/A"}
                      </div>
                      {incident.status === "Pending" && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            updateStatus(incidentId, "Dispatched");
                          }}
                          className="bg-staff-surface text-staff-foreground text-[10px] font-black px-4 py-2 rounded-xl hover:bg-alert transition-colors shadow-lg"
                        >
                          ACTIVATE
                        </button>
                      )}
                    </div>
                  </div>
                  {hosp && (
                    <div
                      className={cn(
                        "mt-3 text-[9px] font-black uppercase tracking-widest flex items-center gap-1 px-2 py-1 rounded-lg border w-fit",
                        full
                          ? "text-alert/80 bg-alert/15 border-alert/30"
                          : "text-alert/80 bg-alert/15 border-alert/30",
                      )}
                      title={`${hosp.name} (${currentCap}/${maxCap})${
                        hosp.beds_updated_at
                          ? ` · Updated ${new Date(hosp.beds_updated_at).toLocaleTimeString()}`
                          : " · Capacity not recently updated"
                      }`}
                    >
                      Nearest Hospital: {hosp.name}{" "}
                      {maxCap > 0 ? `${currentCap}/${maxCap}` : ""}
                      {hosp.beds_updated_at ? null : (
                        <span className="ml-1 text-warning" title="Capacity data may be stale">⚠</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })(),
          )}

          {/* Resolved History Section */}
          {resolvedHistory.length > 0 && (
            <div className="mt-10 hidden">
              <div className="flex items-center gap-2 mb-4 px-2">
                <div className="h-px bg-staff-border flex-1" />
                <span className="text-[10px] font-black text-staff-muted uppercase tracking-widest">
                  Recent History
                </span>
                <div className="h-px bg-staff-border flex-1" />
              </div>

              <div className="space-y-2">
                {resolvedHistory.map((incident) =>
                  (() => {
                    const incidentId = getIncidentId(incident);
                    return (
                      <div
                        key={incidentId}
                        onClick={() => setSelectedIncident(incident)}
                        className={cn(
                          "p-3 rounded-2xl border transition-all duration-300 cursor-pointer flex items-center justify-between",
                          selectedIncidentId === incidentId
                            ? "bg-staff-foreground border-staff-foreground text-staff-page"
                            : "bg-staff-border/20 border-staff-border text-staff-muted hover:bg-staff-border/40",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <CheckCircle
                            className={cn(
                              "w-4 h-4",
                              selectedIncidentId === incidentId
                                ? "text-alert"
                                : "text-staff-muted",
                            )}
                          />
                          <div>
                            <p className="text-[10px] font-black uppercase tracking-tight line-clamp-1">
                              {incident.reporter_phone}
                            </p>
                            <p className="text-[8px] font-bold opacity-50 uppercase tracking-widest">
                              {incident.type} • Resolved
                            </p>
                          </div>
                        </div>
                        <span className="text-[8px] font-bold opacity-40">
                          {new Date(incident.created_at).toLocaleTimeString(
                            [],
                            {
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )}
                        </span>
                      </div>
                    );
                  })(),
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

        <main className="flex min-h-0 min-w-0 flex-1 relative flex-col lg:flex-row">
        {selectedIncident && (
          <header className="relative z-[500] flex items-center justify-between border-b border-staff-border bg-staff-surface px-4 py-3 sm:px-8 lg:hidden">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-alert p-2"><AlertTriangle className="h-5 w-5 text-white" /></div>
              <div><p className="text-[10px] font-black uppercase tracking-[0.25em] text-alert">Selected incident</p><h1 className="text-lg font-black text-staff-foreground sm:text-2xl">{selectedIncident.type} emergency</h1><p className="text-xs text-staff-muted">{selectedIncident.reporter_phone} · {selectedIncident.status}</p></div>
            </div>
            <button onClick={() => setSelectedIncident(null)} className="rounded-xl bg-staff-border px-4 py-2 text-xs font-black uppercase tracking-wider text-staff-muted hover:bg-alert hover:text-white">Back to incidents</button>
          </header>
        )}
        <div className="relative min-h-0 min-w-0 flex-1 bg-staff-page">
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
            className={cn("h-[48vh] min-h-[280px] w-full rounded-none border-0 shadow-none sm:h-[60vh] lg:h-full", !selectedIncident && "hidden")}
          />

          {!selectedIncident && (
            <div className="absolute inset-0 z-[300] overflow-y-auto bg-staff-page p-5 sm:p-8 lg:p-12">
              <div className="mx-auto max-w-xl">
                <div className="mb-6 flex items-center justify-between border-b border-staff-border pb-4">
                  <div><p className="text-[10px] font-black uppercase tracking-[0.3em] text-staff-muted">Incident records</p><h2 className="mt-1 text-2xl font-black text-staff-foreground">Resolved history</h2></div>
                  <span className="rounded-full bg-staff-border px-3 py-1 text-xs font-bold text-staff-muted">{resolvedHistory.length} resolved</span>
                </div>
                {resolvedHistory.length === 0 ? <div className="rounded-xl border border-staff-border bg-staff-surface p-8 text-center text-xs text-staff-muted">No resolved incidents yet.</div> : <div className="space-y-2">{resolvedHistory.map((incident) => { const incidentId = getIncidentId(incident); return <button key={incidentId} onClick={() => setSelectedIncident(incident)} className="flex w-full items-center justify-between rounded-xl border border-staff-border bg-staff-surface px-3 py-2 text-left hover:border-red-500/50"><div><p className="text-sm font-bold text-staff-foreground">{incident.reporter_phone}</p><p className="mt-1 text-[10px] uppercase tracking-widest text-staff-muted">{incident.type} · Resolved</p></div><span className="text-[10px] text-staff-muted">{new Date(incident.updated_at || incident.created_at).toLocaleString()}</span></button>; })}</div>}
              </div>
            </div>
          )}

          {selectedIncident && <div className="absolute top-10 right-10 z-[400] hidden sm:flex flex-col gap-2 scale-90 origin-top-right">
            <button
              onClick={() => setShowHeatmap(!showHeatmap)}
              className={cn(
                "px-6 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-2xl backdrop-blur-md w-48 text-left flex justify-between items-center group",
                showHeatmap
                  ? "bg-alert text-white border-alert"
                  : "bg-staff-surface/80 text-staff-muted border-staff-border",
              )}
            >
              <span>Density Heatmap</span>
              <div
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  showHeatmap ? "bg-staff-foreground animate-pulse" : "bg-staff-border",
                )}
              />
            </button>

            <button
              onClick={() => setShowVolunteers(!showVolunteers)}
              className={cn(
                "px-6 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-2xl backdrop-blur-md w-48 text-left flex justify-between items-center",
                showVolunteers
                  ? "bg-alert text-white border-alert"
                  : "bg-staff-surface/80 text-staff-muted border-staff-border",
              )}
            >
              <span>Volunteer Network</span>
              <div
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  showVolunteers ? "bg-staff-foreground animate-pulse" : "bg-staff-border",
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

          {/* Overlay Grid Effect */}
          <div className="absolute inset-0 pointer-events-none opacity-10 bg-[radial-gradient(#ffffff_1px,transparent_1px)] [background-size:20px_20px]"></div>

          {/* Top Info Bar */}
          {!selectedIncident && (
            <div className="absolute top-10 left-10 z-10 animate-in fade-in slide-in-from-left duration-700">
              <div className="bg-staff-surface/80 backdrop-blur-xl border border-staff-border p-6 rounded-[2.5rem] shadow-2xl min-w-[300px]">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-staff-muted text-[9px] font-black uppercase tracking-[0.4em] mb-1">
                      Fleet Telemetry
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-2xl font-black italic tracking-tighter text-staff-foreground">
                        READY
                      </span>
                      <div className="w-2 h-2 bg-alert rounded-full animate-pulse" />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-staff-muted text-[9px] font-black uppercase tracking-[0.4em] mb-1">
                      Signal Mode
                    </p>
                    <span className="text-[10px] font-black text-alert uppercase tracking-widest bg-alert/10 px-2 py-0.5 rounded border border-alert/20">
                      Satellite Mesh
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-bold">
                    <span className="text-staff-muted uppercase tracking-widest">
                      Network Load
                    </span>
                    <span className="text-staff-foreground">12%</span>
                  </div>
                  <div className="h-1 bg-staff-border rounded-full overflow-hidden">
                    <div className="h-full bg-alert w-[12%]" />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {selectedIncident && (
          <div className="z-30 max-h-[52vh] w-full shrink-0 overflow-y-auto border-t border-staff-border bg-staff-surface p-3 sm:p-4 lg:max-h-full lg:w-[280px] lg:border-l lg:border-t-0">
            <div className="mx-auto flex flex-col items-stretch gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-6">
                  <div className="bg-alert w-2 h-10 rounded-full shadow-[0_0_20px_rgba(220,38,38,0.5)]"></div>
                  <div>
                    <h2 className="text-2xl font-black text-staff-foreground italic tracking-tight uppercase">
                      Emergency Profile
                    </h2>
                    <p className="text-staff-muted text-[9px] font-bold tracking-[0.2em]">
                      Live Telemetry & Geodata
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      label: "Incident ID",
                      val: `#${String(selectedIncidentId || "N/A").slice(0, 8)}`,
                      color: "text-staff-foreground",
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
                    },
                    {
                      label: "Telemetry",
                      val: Number.isFinite(Number(selectedIncident.lat)) && Number.isFinite(Number(selectedIncident.lng))
                        ? `${Number(selectedIncident.lat).toFixed(6)}, ${Number(selectedIncident.lng).toFixed(6)}`
                        : selectedIncident.location_landmark || "Location unconfirmed",
                      color: "text-staff-muted text-xs",
                    },
                  ].map((stat, i) => (
                    <div
                      key={i}
                      className="bg-staff-border/50 p-3 rounded-2xl border border-staff-border"
                    >
                      <p className="text-[9px] font-black text-staff-muted uppercase tracking-widest mb-1">
                        {stat.label}
                      </p>
                      <p
                        className={cn(
                          "font-black tracking-tighter text-sm",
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
                  <p className="mt-3 inline-flex items-center rounded-full border border-alert/30 bg-alert/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-alert/80">
                    Delayed report
                  </p>
                )}
                {recommendation && (
                  <div className="mt-4 bg-staff-border/50 p-4 rounded-2xl border border-staff-border">
                    <p className="text-[9px] font-black text-staff-muted uppercase tracking-widest mb-2">
                      Decision Assist
                    </p>
                    {recommendation.hospital_name ===
                    "No hospital available" ? (
                      <p className="text-xs text-warning font-bold">
                        No hospital data on file yet. Add hospitals under system
                        settings to enable routing recommendations.
                      </p>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-staff-foreground">
                          {recommendation.hospital_name}
                        </p>
                        <p className="text-xs text-staff-muted">
                          ETA: {recommendation.eta_minutes} min
                        </p>
                        <p className="text-xs text-staff-muted">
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

              <div className="hidden"></div>

              <div className="flex w-full flex-col justify-center gap-3">
                <div className="flex items-center gap-2">
                  {dialableReporterPhone ? (
                    <button
                      className="flex-1 bg-staff-foreground text-staff-page py-2 rounded-2xl font-black flex items-center justify-center gap-2 hover:opacity-90 transition-all text-sm"
                      onClick={() =>
                        window.open(`tel:${dialableReporterPhone}`)
                      }
                    >
                      <Phone className="w-4 h-4 fill-staff-page" />
                      CALL
                    </button>
                  ) : (
                    <div className="flex-1 bg-staff-border text-staff-muted py-2 rounded-2xl font-black flex items-center justify-center gap-2 border border-staff-border text-sm">
                      <Phone className="w-4 h-4" />
                      NO PHONE
                    </div>
                  )}

                  <button
                    className="px-3 py-2 bg-alert/15 text-alert rounded-2xl font-black text-xs flex items-center gap-2 border border-alert/20 hover:bg-alert/30 transition-all"
                    onClick={() => setIsChatOpen(true)}
                    title="Open incident chat"
                  >
                    <MessageCircle className="w-4 h-4" />
                    CHAT
                  </button>

                  <button
                    className="px-3 py-2 bg-alert/15 text-alert rounded-2xl font-black text-xs flex items-center gap-2 border border-alert/20 hover:bg-alert/30 transition-all"
                    onClick={() => setIsVideoCallOpen(true)}
                    title="Start live video call for this incident"
                  >
                    <Video className="w-4 h-4" />
                    VIDEO
                  </button>
                </div>

                {dialableReporterPhone && (
                  <div className="text-xs text-staff-muted mt-1 text-center break-words">
                    {dialableReporterPhone}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  {selectedIncident.status !== "Resolved" && (
                    <>
                      {selectedIncident.status === "Dispatched" && (
                        <div
                          className={cn(
                            "col-span-2 px-3 py-2 rounded-2xl border text-center",
                            hasUnitArrived
                              ? "bg-alert/15 border-alert/30"
                              : "bg-alert/10 border-alert/30",
                          )}
                        >
                          <p
                            className={cn(
                              "text-[10px] font-black uppercase tracking-widest",
                              hasUnitArrived ? "text-alert" : "text-alert",
                            )}
                          >
                            {hasUnitArrived
                              ? "Unit Arrived At Incident Site"
                              : "Unit En Route To Incident"}
                          </p>
                        </div>
                      )}
                      <button
                        className="bg-alert text-white py-2 rounded-xl font-black text-[10px] hover:bg-alert-hover transition-all disabled:opacity-50 disabled:cursor-not-allowed"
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
                        className="bg-staff-border text-staff-foreground py-2 rounded-xl font-black text-[10px] hover:bg-staff-border border border-staff-border italic disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-staff-border"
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
                    <div className="col-span-2 bg-staff-border/50 p-3 rounded-2xl border border-staff-border text-center">
                      <p className="text-[10px] font-black uppercase tracking-widest text-staff-muted">
                        Incident Closed
                      </p>
                    </div>
                  )}
                </div>

                <div className="bg-staff-border/40 p-3 rounded-2xl border border-staff-border max-h-28 overflow-y-auto">
                  <p className="text-[9px] font-black text-staff-muted uppercase tracking-widest mb-2">
                    Incident Timeline
                  </p>
                  {timeline.length === 0 ? (
                    <p className="text-xs text-staff-muted">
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
                          className="mb-2"
                        >
                          <p className="text-[10px] text-staff-foreground font-bold">
                            {evt.event_type}
                          </p>
                          <p className="text-[9px] text-staff-muted">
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
