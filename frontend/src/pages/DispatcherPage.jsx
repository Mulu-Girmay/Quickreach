import React, { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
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
  LayoutDashboard,
  ListChecks,
  Users,
  Hospital,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  LogOut,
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
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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

  const updateStatus = async (id, status) => {
    try {
      await apiFetch(`/api/incidents/${id}/status`, {
        method: "PATCH",
        body: { status },
      });
      if (status === "Dispatched") playDispatch();
      if (selectedIncidentId === id) {
        setSelectedIncident((prev) => ({ ...prev, status }));
      }
      fetchIncidents();
    } catch (error) {
      console.error("Status update failed:", error.message);
      addNotification({
        type: "error",
        title: "Action Failed",
        message: error.message || "Could not update status.",
      });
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
    <div className="emergency-shell flex min-h-screen lg:h-screen flex-col lg:flex-row bg-[#0f1419] overflow-hidden font-sans text-slate-100">
      {volunteerHelpRequests.length > 0 && <section aria-live="assertive" className="fixed inset-x-3 top-3 z-[1200] mx-auto max-w-2xl space-y-2">
        {volunteerHelpRequests.map((request) => <article key={request.request_id || `${request.volunteer_id}-${request.created_at}`} className="flex items-center justify-between gap-3 rounded-xl border border-red-400/50 bg-red-950 p-4 text-white shadow-2xl">
          <div><p className="font-bold">Volunteer needs help: {request.volunteer_name}</p><p className="text-xs text-red-100">Location: {Number(request.lat).toFixed(5)}, {Number(request.lng).toFixed(5)}</p></div>
          <div className="flex shrink-0 items-center gap-2"><a href={`https://www.google.com/maps?q=${request.lat},${request.lng}`} target="_blank" rel="noreferrer" className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-red-950">Open map</a><button aria-label="Resolve help request" onClick={async () => { if (request.request_id) await apiFetch(`/api/volunteers/help-requests/${request.request_id}`, { method: "PATCH", body: { status: "resolved" } }); setVolunteerHelpRequests((items) => items.filter((item) => item !== request)); }} className="rounded-lg border border-white/30 px-3 py-2 text-xs">Resolved</button></div>
        </article>)}
      </section>}
      <aside className={cn("flex shrink-0 flex-col border-b border-slate-800 bg-[#1a212a] p-2 lg:h-full lg:border-b-0 lg:border-r", sidebarCollapsed ? "lg:w-[72px]" : "lg:w-[172px]")}>
        <div className="flex items-center justify-between border-b border-slate-800 p-2 pb-4">
          {!sidebarCollapsed && <div><p className="font-black text-white">QUICKREACH</p><p className="text-[9px] font-black uppercase tracking-widest text-red-500">Operations</p></div>}
          <div className="flex items-center gap-1"><button onClick={toggleSound} className="rounded-lg bg-slate-800 p-2 text-red-500 hover:bg-slate-700" title={isSoundEnabled ? "Mute alerts" : "Enable sound alerts"}>{isSoundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}</button><button onClick={() => setSidebarCollapsed((value) => !value)} className="rounded-lg bg-slate-800 p-2 text-slate-400 hover:text-white">{sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}</button></div>
        </div>
        <nav className="flex flex-1 gap-1 overflow-x-auto py-3 lg:block lg:space-y-2 lg:overflow-visible">
          {[
            ["Dashboard", LayoutDashboard, "/dashboard", false],
            ["Incidents", ListChecks, null, activeMainTab === "incidents"],
            ["Manage Volunteers", Users, null, activeMainTab === "volunteers"],
            ["Manage Hospitals", Hospital, "/hospitals", false],
            ["Analytics", BarChart3, "/analytics", false],
          ].map(([label, Icon, path, isActive]) => (
            <button
              key={label}
              onClick={() => {
                if (path) navigate(path);
                else if (label === "Incidents") setActiveMainTab("incidents");
                else if (label === "Manage Volunteers") setActiveMainTab("volunteers");
              }}
              className={cn(
                "flex min-w-max items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-[11px] font-semibold transition-colors lg:w-full",
                isActive
                  ? "bg-blue-700 text-white"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && label}
            </button>
          ))}
        </nav>
        {!sidebarCollapsed && (
          <div className="mb-2 flex items-center gap-3 rounded-2xl bg-slate-800/80 p-3 border border-white/5">
            {user?.avatar ? (
              <img
                src={user.avatar}
                alt={user.name || "Dispatcher"}
                className="h-9 w-9 rounded-xl object-cover shrink-0 border border-white/10"
              />
            ) : (
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-red-500/20 to-slate-800 border border-red-500/30 text-xs font-black text-red-400">
                {(() => {
                  const name = user?.name;
                  const email = user?.email;
                  if (name && name.trim()) {
                    const parts = name.trim().split(/\s+/);
                    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
                    return name.slice(0, 2).toUpperCase();
                  }
                  if (email) return email.slice(0, 2).toUpperCase();
                  return "DI";
                })()}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-bold text-white" title={user?.name || user?.email}>
                {user?.name || user?.email?.split("@")[0] || "Dispatcher"}
              </p>
              <p className="text-[9px] font-black uppercase tracking-widest text-red-400">
                {user?.role || "Dispatcher"}
              </p>
              {user?.email && (
                <p className="truncate text-[10px] text-slate-400" title={user.email}>
                  {user.email}
                </p>
              )}
            </div>
          </div>
        )}
        <button onClick={signOut} className="flex items-center justify-center gap-2 rounded-xl p-2 text-xs font-bold text-slate-500 hover:bg-slate-800 hover:text-white"><LogOut className="h-4 w-4" />{!sidebarCollapsed && "Sign out"}</button>
      </aside>
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Tab Switcher */}
        <header className="flex min-h-12 items-center justify-between gap-2 border-b border-slate-800 bg-[#1a212a] px-3 py-1.5 shrink-0 z-30">
          <div className="flex min-w-0 items-center gap-2">
            <div className="mr-1 hidden items-center gap-2 sm:flex">
              <span className="text-sm font-bold text-slate-100">{user?.agency_name || "Health Agency"}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-green-900/60 px-2 py-1 text-[9px] font-semibold text-green-200"><span className="h-1.5 w-1.5 rounded-full bg-green-400" />Connected</span>
            </div>
            <button
              onClick={() => setActiveMainTab("incidents")}
              className={cn(
                "flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[10px] font-semibold transition-all",
                activeMainTab === "incidents"
                  ? "bg-blue-700 text-white"
                  : "text-slate-400 hover:bg-slate-800 hover:text-white",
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
                  : "text-slate-400 hover:bg-slate-800 hover:text-white",
              )}
            >
              <Users className="h-4 w-4" />
              <span>Volunteer approvals</span>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-black text-slate-300">
                {volunteers.length}
              </span>
              {volunteers.filter((v) => v.approval_status === "pending").length >
                0 && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-black text-amber-300 border border-amber-500/30">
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
            <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-slate-400">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span>
                {volunteers.filter((v) => v.is_online).length} online
              </span>
            </div>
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
                "w-full lg:w-[196px] lg:min-w-[196px] max-h-[52vh] lg:max-h-none bg-[#10161d] border-r border-slate-800 flex flex-col z-20",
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
        <header className="hidden p-5 sm:p-8 border-b border-slate-800 bg-transparent">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-2xl font-black text-white flex items-center gap-2 tracking-tighter">
              <div className="bg-red-600 p-1.5 rounded-lg shadow-lg shadow-red-900/20">
                <Bell className="text-white w-5 h-5 fill-white" />
              </div>
              QUICKREACH <span className="text-red-600">HQ</span>
            </h1>
            {/* Sound toggle — glows red + pulses when an SOS arrived while muted */}
            <div className="relative ml-2 hidden">
              {hasUnacknowledgedSOS && (
                <span className="absolute -inset-1.5 rounded-xl bg-red-500 animate-ping opacity-60 pointer-events-none" />
              )}
              <button
                onClick={toggleSound}
                className={cn(
                  "relative bg-slate-800 p-1.5 rounded-lg border hover:bg-slate-700 transition-colors group",
                  isSoundEnabled
                    ? "border-red-500/30"
                    : hasUnacknowledgedSOS
                      ? "border-red-500 shadow-[0_0_12px_rgba(239,68,68,0.6)]"
                      : "border-red-500/30",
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
                  <Volume2 className="w-5 h-5 text-red-500" />
                ) : (
                  <VolumeX
                    className={cn(
                      "w-5 h-5",
                      hasUnacknowledgedSOS
                        ? "text-red-400 animate-pulse"
                        : "text-red-500",
                    )}
                  />
                )}
              </button>
            </div>
          </div>

          {/* Missed-SOS nudge banner */}
          {hasUnacknowledgedSOS && (
            <div className="mt-3 flex items-center gap-2 bg-red-600/20 border border-red-500/40 rounded-xl px-3 py-2 animate-pulse">
              <Bell className="w-3.5 h-3.5 text-red-400 fill-red-400 shrink-0" />
              <p className="text-[10px] font-black text-red-400 uppercase tracking-wider flex-1">
                SOS received — Enable sound to hear alerts
              </p>
              <button
                onClick={() => {
                  pendingAlertRef.current = false;
                  setHasUnacknowledgedSOS(false);
                }}
                className="text-red-500 text-[9px] font-black uppercase tracking-widest hover:text-red-300 ml-1"
              >
                Dismiss
              </button>
            </div>
          )}
          
         
        </header>

        <div className="!hidden flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
          {activeIncidents.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 opacity-20">
              <Clock className="w-12 h-12 text-slate-400 mb-2" />
              <p className="font-black uppercase tracking-widest text-[10px] text-slate-400 text-center">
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
                      ? "bg-white border-white text-slate-900 shadow-[0_0_30px_rgba(255,255,255,0.1)] scale-[0.98]"
                      : "bg-slate-800/40 border-slate-800 text-slate-400 hover:border-slate-700 hover:bg-slate-800",
                    incident.status === "Pending" &&
                      selectedIncidentId !== incidentId &&
                      "border-red-600/30 bg-red-600/5",
                  )}
                >
                  <div className="flex justify-between items-center mb-2">
                    <span
                      className={cn(
                        "text-[10px] font-black px-3 py-1 rounded-full uppercase tracking-widest border",
                        incident.type === "Fire"
                          ? "bg-red-500/10 border-red-500/20 text-red-500"
                          : "bg-red-500/10 border-red-500/20 text-red-500",
                        selectedIncidentId === incidentId &&
                          "bg-slate-900 text-white border-slate-900",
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
                    <div className="mb-3 inline-flex items-center rounded-full border border-red-400/30 bg-red-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-widest text-red-300">
                      Delayed report
                    </div>
                  )}

                  <div className="mb-2">
                    <h3
                      className={cn(
                        "text-base font-black tracking-tight",
                        selectedIncidentId === incidentId
                          ? "text-slate-900"
                          : "text-slate-200",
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
                          ? "text-red-600 bg-red-600/10 animate-pulse"
                          : "text-red-600 bg-red-600/10",
                      )}
                    >
                      {incident.status}
                    </div>
                    <div className="flex gap-2">
                      <div className="text-[9px] font-black uppercase tracking-widest text-red-300 flex items-center gap-1 bg-slate-800/90 border border-red-400/30 px-2 py-1 rounded-lg">
                        <MapPin className="w-3 h-3 text-red-300" />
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
                          className="bg-slate-900 text-white text-[10px] font-black px-4 py-2 rounded-xl hover:bg-red-600 transition-colors shadow-lg"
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
                          ? "text-red-300 bg-red-900/30 border-red-400/30"
                          : "text-red-300 bg-red-900/30 border-red-400/30",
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
                        <span className="ml-1 text-amber-400" title="Capacity data may be stale">⚠</span>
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
                <div className="h-px bg-slate-800 flex-1" />
                <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                  Recent History
                </span>
                <div className="h-px bg-slate-800 flex-1" />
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
                            ? "bg-slate-100 border-white text-slate-900"
                            : "bg-slate-800/20 border-white/5 text-slate-500 hover:bg-slate-800/40",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <CheckCircle
                            className={cn(
                              "w-4 h-4",
                              selectedIncidentId === incidentId
                                ? "text-red-600"
                                : "text-slate-600",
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
          <header className="relative z-[500] flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-3 sm:px-8 lg:hidden">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-red-600 p-2"><AlertTriangle className="h-5 w-5 text-white" /></div>
              <div><p className="text-[10px] font-black uppercase tracking-[0.25em] text-red-400">Selected incident</p><h1 className="text-lg font-black text-white sm:text-2xl">{selectedIncident.type} emergency</h1><p className="text-xs text-slate-400">{selectedIncident.reporter_phone} · {selectedIncident.status}</p></div>
            </div>
            <button onClick={() => setSelectedIncident(null)} className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-black uppercase tracking-wider text-slate-300 hover:bg-red-600 hover:text-white">Back to incidents</button>
          </header>
        )}
        <div className="relative min-h-0 min-w-0 flex-1 bg-slate-950">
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
            <div className="absolute inset-0 z-[300] overflow-y-auto bg-slate-950 p-5 sm:p-8 lg:p-12">
              <div className="mx-auto max-w-xl">
                <div className="mb-6 flex items-center justify-between border-b border-slate-800 pb-4">
                  <div><p className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">Incident records</p><h2 className="mt-1 text-2xl font-black text-white">Resolved history</h2></div>
                  <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-slate-400">{resolvedHistory.length} resolved</span>
                </div>
                {resolvedHistory.length === 0 ? <div className="rounded-xl border border-white/10 bg-slate-900 p-8 text-center text-xs text-slate-500">No resolved incidents yet.</div> : <div className="space-y-2">{resolvedHistory.map((incident) => { const incidentId = getIncidentId(incident); return <button key={incidentId} onClick={() => setSelectedIncident(incident)} className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-left hover:border-red-500/50"><div><p className="text-sm font-bold text-white">{incident.reporter_phone}</p><p className="mt-1 text-[10px] uppercase tracking-widest text-slate-500">{incident.type} · Resolved</p></div><span className="text-[10px] text-slate-500">{new Date(incident.updated_at || incident.created_at).toLocaleString()}</span></button>; })}</div>}
              </div>
            </div>
          )}

          {selectedIncident && <div className="absolute top-10 right-10 z-[400] hidden sm:flex flex-col gap-2 scale-90 origin-top-right">
            <button
              onClick={() => setShowHeatmap(!showHeatmap)}
              className={cn(
                "px-6 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-2xl backdrop-blur-md w-48 text-left flex justify-between items-center group",
                showHeatmap
                  ? "bg-red-600 text-white border-red-400"
                  : "bg-slate-900/80 text-slate-400 border-white/5",
              )}
            >
              <span>Density Heatmap</span>
              <div
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  showHeatmap ? "bg-white animate-pulse" : "bg-slate-700",
                )}
              />
            </button>

            <button
              onClick={() => setShowVolunteers(!showVolunteers)}
              className={cn(
                "px-6 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest border transition-all shadow-2xl backdrop-blur-md w-48 text-left flex justify-between items-center",
                showVolunteers
                  ? "bg-red-600 text-white border-red-400"
                  : "bg-slate-900/80 text-slate-400 border-white/5",
              )}
            >
              <span>Volunteer Network</span>
              <div
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  showVolunteers ? "bg-white animate-pulse" : "bg-slate-700",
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
              <div className="bg-slate-900/80 backdrop-blur-xl border border-white/5 p-6 rounded-[2.5rem] shadow-2xl min-w-[300px]">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <p className="text-slate-500 text-[9px] font-black uppercase tracking-[0.4em] mb-1">
                      Fleet Telemetry
                    </p>
                    <div className="flex items-center gap-1.5">
                      <span className="text-2xl font-black italic tracking-tighter text-white">
                        READY
                      </span>
                      <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-500 text-[9px] font-black uppercase tracking-[0.4em] mb-1">
                      Signal Mode
                    </p>
                    <span className="text-[10px] font-black text-red-500 uppercase tracking-widest bg-red-500/10 px-2 py-0.5 rounded border border-red-500/20">
                      Satellite Mesh
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between items-center text-[10px] font-bold">
                    <span className="text-slate-500 uppercase tracking-widest">
                      Network Load
                    </span>
                    <span className="text-white">12%</span>
                  </div>
                  <div className="h-1 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-red-600 w-[12%]" />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {selectedIncident && (
          <div className="z-30 max-h-[52vh] w-full shrink-0 overflow-y-auto border-t border-slate-800 bg-[#1a212a] p-3 sm:p-4 lg:max-h-full lg:w-[280px] lg:border-l lg:border-t-0">
            <div className="mx-auto flex flex-col items-stretch gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-6">
                  <div className="bg-red-600 w-2 h-10 rounded-full shadow-[0_0_20px_rgba(220,38,38,0.5)]"></div>
                  <div>
                    <h2 className="text-2xl font-black text-white italic tracking-tight uppercase">
                      Emergency Profile
                    </h2>
                    <p className="text-slate-500 text-[9px] font-bold tracking-[0.2em]">
                      Live Telemetry & Geodata
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    {
                      label: "Incident ID",
                      val: `#${String(selectedIncidentId || "N/A").slice(0, 8)}`,
                      color: "text-white",
                    },
                    {
                      label: "Priority",
                      val: selectedIncident.triage_score || "N/A",
                      color: "text-red-500",
                    },
                    {
                      label: "Status",
                      val: selectedIncident.status,
                      color: "text-red-500",
                    },
                    {
                      label: "Telemetry",
                      val: Number.isFinite(Number(selectedIncident.lat)) && Number.isFinite(Number(selectedIncident.lng))
                        ? `${Number(selectedIncident.lat).toFixed(6)}, ${Number(selectedIncident.lng).toFixed(6)}`
                        : selectedIncident.location_landmark || "Location unconfirmed",
                      color: "text-slate-400 text-xs",
                    },
                  ].map((stat, i) => (
                    <div
                      key={i}
                      className="bg-slate-800/50 p-3 rounded-2xl border border-white/5"
                    >
                      <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-1">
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
                  <p className="text-xs text-red-400 mt-3 font-bold">
                    SLA Due:{" "}
                    {new Date(selectedIncident.sla_due_at).toLocaleTimeString()}
                  </p>
                )}

                {selectedIncident.offline_created && (
                  <p className="mt-3 inline-flex items-center rounded-full border border-red-400/30 bg-red-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-widest text-red-300">
                    Delayed report
                  </p>
                )}
                {recommendation && (
                  <div className="mt-4 bg-slate-800/50 p-4 rounded-2xl border border-white/5">
                    <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-2">
                      Decision Assist
                    </p>
                    {recommendation.hospital_name ===
                    "No hospital available" ? (
                      <p className="text-xs text-amber-400 font-bold">
                        No hospital data on file yet. Add hospitals under system
                        settings to enable routing recommendations.
                      </p>
                    ) : (
                      <>
                        <p className="text-sm font-bold text-white">
                          {recommendation.hospital_name}
                        </p>
                        <p className="text-xs text-slate-400">
                          ETA: {recommendation.eta_minutes} min
                        </p>
                        <p className="text-xs text-slate-400">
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
                      className="flex-1 bg-white text-slate-900 py-2 rounded-2xl font-black flex items-center justify-center gap-2 hover:bg-slate-200 transition-all text-sm"
                      onClick={() =>
                        window.open(`tel:${dialableReporterPhone}`)
                      }
                    >
                      <Phone className="w-4 h-4 fill-slate-900" />
                      CALL
                    </button>
                  ) : (
                    <div className="flex-1 bg-slate-800 text-slate-400 py-2 rounded-2xl font-black flex items-center justify-center gap-2 border border-white/10 text-sm">
                      <Phone className="w-4 h-4" />
                      NO PHONE
                    </div>
                  )}

                  <button
                    className="px-3 py-2 bg-red-600/20 text-red-400 rounded-2xl font-black text-xs flex items-center gap-2 border border-red-500/20 hover:bg-red-600/30 transition-all"
                    onClick={() => setIsChatOpen(true)}
                    title="Open incident chat"
                  >
                    <MessageCircle className="w-4 h-4" />
                    CHAT
                  </button>

                  <button
                    className="px-3 py-2 bg-red-600/20 text-red-400 rounded-2xl font-black text-xs flex items-center gap-2 border border-red-500/20 hover:bg-red-600/30 transition-all"
                    onClick={() => setIsVideoCallOpen(true)}
                    title="Start live video call for this incident"
                  >
                    <Video className="w-4 h-4" />
                    VIDEO
                  </button>
                </div>

                {dialableReporterPhone && (
                  <div className="text-xs text-slate-400 mt-1 text-center break-words">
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
                              ? "bg-red-500/15 border-red-500/30"
                              : "bg-red-500/10 border-red-500/30",
                          )}
                        >
                          <p
                            className={cn(
                              "text-[10px] font-black uppercase tracking-widest",
                              hasUnitArrived ? "text-red-400" : "text-red-400",
                            )}
                          >
                            {hasUnitArrived
                              ? "Unit Arrived At Incident Site"
                              : "Unit En Route To Incident"}
                          </p>
                        </div>
                      )}
                      <button
                        className="bg-red-600 text-white py-2 rounded-xl font-black text-[10px] hover:bg-red-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={() =>
                          updateStatus(selectedIncidentId, "Dispatched")
                        }
                        disabled={selectedIncident.status === "Dispatched"}
                      >
                        {selectedIncident.status === "Dispatched"
                          ? "DISPATCHED"
                          : "ACTIVATE & DISPATCH"}
                      </button>
                      <button
                        className="bg-slate-800 text-white py-2 rounded-xl font-black text-[10px] hover:bg-slate-700 border border-white/5 italic disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-slate-800"
                        onClick={() =>
                          updateStatus(selectedIncidentId, "Resolved")
                        }
                        disabled={selectedIncident.status !== "Dispatched"}
                        title={
                          selectedIncident.status !== "Dispatched"
                            ? "Dispatch a responder before resolving this incident"
                            : undefined
                        }
                      >
                        RESOLVE
                      </button>
                    </>
                  )}
                  {selectedIncident.status === "Resolved" && (
                    <div className="col-span-2 bg-slate-800/50 p-3 rounded-2xl border border-white/5 text-center">
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                        Incident Closed
                      </p>
                    </div>
                  )}
                </div>

                <div className="bg-slate-800/40 p-3 rounded-2xl border border-white/5 max-h-28 overflow-y-auto">
                  <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-2">
                    Incident Timeline
                  </p>
                  {timeline.length === 0 ? (
                    <p className="text-xs text-slate-500">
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
                          <p className="text-[10px] text-white font-bold">
                            {evt.event_type}
                          </p>
                          <p className="text-[9px] text-slate-500">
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
