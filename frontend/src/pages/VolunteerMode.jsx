import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  UserCheck,
  MapPin,
  Bell,
  Navigation,
  Clock,
  AlertTriangle,
  Heart,
  Activity,
  Star,
  ChevronRight,
  Circle,
  RefreshCw,
  Phone,
  WifiOff,
  Ambulance,
  LifeBuoy,
  CheckCircle2,
} from "lucide-react";
import { IncidentMap } from "../components/IncidentMap";
import { apiFetch } from "../lib/api";
import { connectSocket } from "../lib/socket";
import { useLocation } from "react-router-dom";

const getIncidentLocationName = (lat, lng) => {
  const nLat = Number(lat);
  const nLng = Number(lng);
  if (!Number.isFinite(nLat) || !Number.isFinite(nLng)) return "Unknown Location";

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
  let minDist = Infinity;
  for (const lm of landmarks) {
    const dLat = ((lm.lat - nLat) * Math.PI) / 180;
    const dLng = ((lm.lng - nLng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((nLat * Math.PI) / 180) *
        Math.cos((lm.lat * Math.PI) / 180) *
        Math.sin(dLng / 2) ** 2;
    const d = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    if (d < minDist) {
      minDist = d;
      nearest = lm;
    }
  }

  if (nearest && minDist <= 5) {
    return `${nearest.name} (~${minDist.toFixed(1)} km)`;
  }
  return `GPS (${nLat.toFixed(3)}, ${nLng.toFixed(3)})`;
};

export const VolunteerMode = () => {
  const routeLocation = useLocation();
  const isDashboardRoute = routeLocation.pathname === "/volunteer";
  const isActiveRoute = routeLocation.pathname === "/active" || routeLocation.pathname === "/volunteer/active";
  const isAllIncidentsRoute = routeLocation.pathname === "/volunteer/incidents";
  const isHistoryRoute = routeLocation.pathname === "/volunteer/history";
  const isProfileRoute = routeLocation.pathname === "/volunteer/profile";
  const [isOnline, setIsOnline] = useState(false);
  const [nearbyIncidents, setNearbyIncidents] = useState([]);
  const [allAvailableIncidents, setAllAvailableIncidents] = useState([]);
  const [profile, setProfile] = useState(null);
  const [responseHistory, setResponseHistory] = useState([]);
  const [location, setLocation] = useState(null);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [safetyChecklist, setSafetyChecklist] = useState({ ppe: false, scene_safe: false, communication: false });
  const [acceptedIncidentIds, setAcceptedIncidentIds] = useState([]);
  const displayedIncidents = isActiveRoute
    ? nearbyIncidents.filter((inc) => acceptedIncidentIds.includes(inc.id || inc._id))
    : nearbyIncidents;
  const [stats, setStats] = useState({
    alerts: 0,
    accepted: 0,
    responseRate: 0,
  });
  const [approvalMessage, setApprovalMessage] = useState(null);
  const [locationToast, setLocationToast] = useState(null);
  const lastLocationSyncRef = useRef({ time: 0, lat: null, lng: null });
  const showLocationToast = (type, message) => {
    setLocationToast({ type, message });
    window.setTimeout(() => setLocationToast(null), 1000);
  };

  useEffect(() => {
    const targetId = routeLocation.pathname.endsWith("/active")
      ? "active-incidents"
      : routeLocation.pathname.endsWith("/incidents")
        ? "all-incidents"
        : "volunteer-dashboard";
    requestAnimationFrame(() => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [routeLocation.pathname]);

  const handleToggleOnline = async () => {
    const nextValue = !isOnline;
    setApprovalMessage(null);
    try {
      await apiFetch("/api/volunteers/me/status", {
        method: "PATCH",
        body: {
          is_online: nextValue,
          ...(location ? { lat: location.lat, lng: location.lng } : {}),
        },
      });
      setIsOnline(nextValue);
      if (location) {
        lastLocationSyncRef.current = {
          time: Date.now(),
          lat: location.lat,
          lng: location.lng,
        };
      }
    } catch (error) {
      console.error("Volunteer status sync failed:", error.message);
      setIsOnline(false);
      setApprovalMessage(
        error.message || "Failed to update status. Check your approval state.",
      );
    }
  };

  const loadProfile = async () => {
    try {
      const payload = await apiFetch("/api/volunteers/me");
      setProfile(payload.volunteer || null);
      if (payload.volunteer) setIsOnline(!!payload.volunteer.is_online);
      if (payload.volunteer?.role === "volunteer") await loadResponseHistory();
    } catch (error) {
      console.error("Volunteer profile load failed:", error.message);
    }
  };

  const loadResponseHistory = async () => {
    try {
      const payload = await apiFetch("/api/volunteers/me/history");
      setResponseHistory(payload.incidents || []);
      const metrics = payload.metrics || {};
      setStats((current) => ({
        ...current,
        accepted: Number(metrics.total || 0),
        responseRate: metrics.total ? Math.round((Number(metrics.completed || 0) / Number(metrics.total)) * 100) : 0,
      }));
    } catch (error) {
      console.error("Volunteer history load failed:", error.message);
    }
  };

  const fetchNearbyIncidents = async () => {
    try {
      const payload = await apiFetch("/api/incidents");
      const incidents = payload.incidents || [];
      const assigned = incidents.filter((incident) =>
        String(incident.assigned_volunteer_id || "") === String(profile?._id || profile?.id || "") &&
        !["Resolved", "Cancelled", "False alarm"].includes(incident.status),
      );
      setAcceptedIncidentIds(assigned.map((incident) => incident.id || incident._id));
      if (assigned.length) setSelectedIncident((current) => current || assigned[0]);
      const allPending = incidents.filter((incident) =>
        ["Pending", "Acknowledged"].includes(incident.status) && !incident.assigned_volunteer_id,
      );

      setAllAvailableIncidents(allPending);
      const matched = location
        ? allPending.map((inc) => ({ ...inc, distance: calculateDistance(location.lat, location.lng, inc.lat, inc.lng) })).filter((inc) => inc.distance <= 10).sort((a, b) => a.distance - b.distance)
        : allPending;
      setNearbyIncidents(matched);
      setStats((current) => ({ ...current, alerts: matched.length }));
    } catch (error) {
      console.error("Fetch incidents failed:", error.message);
    }
  };

  const handleAcceptIncident = async (incident) => {
    const id = incident.id || incident._id;
    if (!id) {
      alert("Invalid incident id");
      return;
    }
    try {
      const payload = await apiFetch(`/api/incidents/${id}/volunteer-accept`, {
        method: "POST",
      });
      setAcceptedIncidentIds((prev) =>
        prev.includes(id) ? prev : [...prev, id],
      );
      setSelectedIncident({ ...incident, ...(payload.incident || {}), id });
      setSafetyChecklist({ ppe: false, scene_safe: false, communication: false });
      void loadResponseHistory();
    } catch (error) {
      console.error("Volunteer accept failed:", error.message);
      alert(error.message || "Could not accept incident.");

      fetchNearbyIncidents();
    }
  };

  const handleVolunteerProgress = async (progress) => {
    const incidentId = selectedIncident?.id || selectedIncident?._id;
    if (!incidentId) return;
    try {
      const payload = await apiFetch(`/api/incidents/${incidentId}/progress`, {
        method: "PATCH",
        body: {
          progress,
          ...(progress === "en_route" ? { safety_checklist: safetyChecklist } : {}),
          ...(progress === "done" ? { outcome: "treated", note: "Volunteer marked the response complete." } : {}),
        },
      });
      const updatedIncident = payload.incident || {};
      setSelectedIncident((current) => ({ ...current, ...updatedIncident, id: incidentId }));
      if (["done", "cannot_reach"].includes(progress)) {
        setNearbyIncidents((current) => current.filter((item) => String(item._id || item.id) !== String(incidentId)));
        setAllAvailableIncidents((current) => current.filter((item) => String(item._id || item.id) !== String(incidentId)));
        setAcceptedIncidentIds((current) => current.filter((id) => String(id) !== String(incidentId)));
        setSelectedIncident(null);
        setSafetyChecklist({ ppe: false, scene_safe: false, communication: false });
      } else setNearbyIncidents((current) => current.map((item) => (String(item._id || item.id) === String(incidentId) ? { ...item, ...updatedIncident } : item)));
      void loadResponseHistory();
      setApprovalMessage(progress === "cannot_reach" ? "Dispatch has been told you cannot reach this incident." : null);
    } catch (error) {
      setApprovalMessage(error.message || "Could not update incident progress.");
    }
  };

  const handleNeedHelp = async () => {
    try {
      let currentLocation = location;
      if (!currentLocation && navigator.geolocation) {
        currentLocation = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
          (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
          reject,
          { enableHighAccuracy: true, timeout: 8000 },
        ));
      }
      if (!currentLocation) throw new Error("Current location is required to request help.");
      await apiFetch("/api/volunteers/me/help", {
        method: "POST",
        body: { lat: currentLocation.lat, lng: currentLocation.lng },
      });
      showLocationToast("success", "Dispatch has received your request for help.");
    } catch (error) {
      showLocationToast("error", error.message || "Could not send your help request.");
    }
  };

  const calculateDistance = (lat1, lon1, lat2, lon2) => {
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  useEffect(() => {
    loadProfile();
    // Watch Location
    if (navigator.geolocation) {
      const watchId = navigator.geolocation.watchPosition(
        (pos) =>
          setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => console.error("GPS Error:", err),
        { enableHighAccuracy: true },
      );
      return () => navigator.geolocation.clearWatch(watchId);
    }
  }, []);

  useEffect(() => {
    if (!profile) return;

    const syncStatus = async (extra = {}) => {
      try {
        await apiFetch("/api/volunteers/me/status", {
          method: "PATCH",
          body: { is_online: isOnline, ...extra },
        });
      } catch (error) {
        console.error("Volunteer status sync failed:", error.message);
        if (isOnline) {
          setIsOnline(false);
          setApprovalMessage(
            error.message || "Your volunteer account is pending approval.",
          );
        }
      }
    };

    syncStatus(location ? { lat: location.lat, lng: location.lng } : {});
    if (location) {
      lastLocationSyncRef.current = {
        time: Date.now(),
        lat: location.lat,
        lng: location.lng,
      };
    }
  }, [isOnline, profile]);

  useEffect(() => {
    if (!profile || !isOnline || !location) return;

    const now = Date.now();
    const last = lastLocationSyncRef.current;
    if (now - last.time < 15000) return;

    lastLocationSyncRef.current = {
      time: now,
      lat: location.lat,
      lng: location.lng,
    };

    apiFetch("/api/volunteers/me/status", {
      method: "PATCH",
      body: { is_online: isOnline, lat: location.lat, lng: location.lng },
    }).catch((error) => {
      console.error("Volunteer location sync failed:", error.message);
    });
  }, [location, isOnline, profile]);

  useEffect(() => {
    if (!isOnline) return;
    fetchNearbyIncidents();

    const socket = connectSocket();
    const refreshNearbyIncidents = () => fetchNearbyIncidents();

    socket.on("new-incident", refreshNearbyIncidents);
    socket.on("incident-updated", refreshNearbyIncidents);

    return () => {
      socket.off("new-incident", refreshNearbyIncidents);
      socket.off("incident-updated", refreshNearbyIncidents);
    };
  }, [isOnline]); // location intentionally excluded — socket setup doesn't depend on it

  // Separate effect: re-fetch nearby incidents when location changes (no socket churn)
  useEffect(() => {
    if (!isOnline || !location) return;
    fetchNearbyIncidents();
  }, [location]);

  useEffect(() => {
    if (!selectedIncident) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setSelectedIncident(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedIncident]);

  return (
    <div id="volunteer-dashboard" className="relative min-w-0 flex-1 overflow-x-hidden pb-20 md:p-6 md:pb-6">
      <div id="active-incidents" className="sr-only">My Active Incidents</div>
      {/* Background decorative elements */}
      <div className="fixed inset-0 pointer-events-none hidden" />

      {/* Header with Glassmorphism */}
      <motion.header
        id="volunteer-profile"
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="relative z-10 border-b border-border bg-surface px-4 py-3 md:mb-5 md:rounded-xl md:border md:px-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold leading-6">Hello {profile?.name?.split(" ")[0] || "Volunteer"}</h1>
            <div className="mt-1 flex items-center gap-2 text-[10px] text-muted">
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5"><span className={`h-1.5 w-1.5 rounded-full ${isOnline ? "bg-success" : "bg-muted"}`} />{isOnline ? "Online" : "Offline"}</span>
              <span>Synced {location ? `${Math.max(0, Math.floor((Date.now() - lastLocationSyncRef.current.time) / 1000))}s ago` : "waiting for GPS"}</span>
            </div>
          </div>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold ${location ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}><MapPin size={12} />GPS: {location ? "good" : "waiting"}</span>
        </div>
        {approvalMessage && (
          <div className="mt-3 bg-warning/10 border border-warning/30 rounded-2xl px-4 py-3 text-sm text-warning">
            {approvalMessage}
          </div>
        )}
      </motion.header>

      {isDashboardRoute && <section className="relative z-10 mx-3 my-3 flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-3 md:mx-0 md:mb-5" aria-label="Availability">
        <div><h2 className="text-sm font-bold">Available</h2><p className="text-[10px] text-muted">Receiving nearby {profile?.approved_skills?.join(" and ") || "emergency"} alerts</p></div>
        <div className="flex items-center gap-2">{selectedIncident && acceptedIncidentIds.includes(selectedIncident.id || selectedIncident._id) && <button type="button" onClick={() => setSelectedIncident(selectedIncident)} className="hidden min-h-10 rounded-lg border border-border px-3 text-xs font-semibold text-accent md:inline-flex">View active mission</button>}<button type="button" onClick={handleToggleOnline} aria-pressed={isOnline} className={`min-h-11 min-w-11 rounded-full px-3 text-xs font-bold text-white ${isOnline ? "bg-success" : "bg-muted"}`}>{isOnline ? "ON" : "OFF"}</button></div>
      </section>}

      {/* Stats Row - dashboard only */}
      {isDashboardRoute && <motion.div
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.1 }}
        className="hidden grid-cols-3 gap-3 mb-6"
      >
        {[
          {
            icon: AlertTriangle,
            label: "Alerts",
            value: stats.alerts,
            color: "text-alert",
          },
          {
            icon: Heart,
            label: "Accepted",
            value: stats.accepted,
            color: "text-pink-500",
          },
          {
            icon: Star,
            label: "Response",
            value: `${stats.responseRate}%`,
            color: "text-yellow-500",
          },
        ].map((stat, index) => (
          <motion.div
            key={index}
            whileHover={{ scale: 1.02 }}
            className="rounded-2xl border border-border bg-surface p-4 text-center"
          >
            <stat.icon className={`w-5 h-5 ${stat.color} mx-auto mb-1`} />
            <p className="text-xl font-bold">{stat.value}</p>
            <p className="text-xs text-muted">{stat.label}</p>
          </motion.div>
        ))}
      </motion.div>}

      {isDashboardRoute && responseHistory.length > 0 && <section className="relative z-10 mx-3 mb-4 rounded-xl border border-border bg-page p-4 lg:mx-0" aria-labelledby="response-history-title">
        <h2 id="response-history-title" className="mb-3 text-sm font-bold text-foreground">Recent response history</h2>
        <div className="space-y-2">{responseHistory.slice(0, 5).map((item) => <div key={item._id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm"><span>{item.type} · {new Date(item.created_at).toLocaleDateString()}</span><span className={item.status === "Resolved" ? "text-success" : "text-muted"}>{item.status}</span></div>)}</div>
      </section>}

      <main className={`relative z-10 ${isHistoryRoute || isProfileRoute ? "hidden" : ""}`}>
        {!isOnline ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="mx-3 flex flex-col items-center justify-center rounded-xl border border-border bg-surface py-16 text-center lg:mx-0"
          >
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-border">
              <UserCheck className="h-8 w-8 text-muted" />
            </div>
            <h2 className="mb-2 text-xl font-bold">Ready to help?</h2>
            <p className="max-w-xs text-sm text-muted">
              Switch to Online mode to receive alerts for nearby emergencies
              requiring first aid.
            </p>
            {profile?.name && (
              <p className="text-xs text-muted/60 mt-4">
                Signed in as {profile.name}
              </p>
            )}
          </motion.div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={`mx-3 grid gap-3 md:mx-0 md:grid-cols-2 md:items-start ${(isAllIncidentsRoute || isHistoryRoute || isProfileRoute) ? "hidden" : ""}`}
            >
              {/* Live Map */}
              {selectedIncident && (
                <motion.div
                  id="active-incident"
                  initial={{ opacity: 0, y: -20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="relative md:hidden"
                >
                  <div className="flex justify-between items-center mb-4">
                    <h2 className="text-lg font-bold flex items-center gap-2">
                      <MapPin className="text-alert w-5 h-5" />
                      Live Incident Map
                    </h2>
                    <button
                      onClick={() => setSelectedIncident(null)}
                      className="text-sm text-muted hover:text-foreground transition-colors"
                    >
                      Close Map
                    </button>
                  </div>
                  <div className="relative h-[24vh] min-h-[170px] overflow-hidden rounded-xl border border-border bg-surface shadow-sm sm:h-[34vh]">                    <IncidentMap
                      userLocation={location && [location.lat, location.lng]}
                      activeIncident={selectedIncident}
                      showHeatmap={false}
                      className="h-full rounded-xl border-0 shadow-none"
                    />
                    <div className="absolute left-2 right-2 top-2 z-[500] rounded-lg border border-border bg-page/95 px-3 py-2 shadow-sm">
                      <div className="flex items-center gap-2 text-xs font-bold text-foreground"><Ambulance className="h-4 w-4 text-accent" />Step: {selectedIncident.status || "Dispatched"}<span className="ml-auto font-mono text-accent">{selectedIncident.eta_minutes ? `ETA ${selectedIncident.eta_minutes} min` : "Active"}</span></div>
                    </div>
                    {/* Map overlay indicators */}
                    <div className="absolute bottom-4 left-4 right-4 flex justify-between items-center">
                      <div className="flex items-center gap-2 rounded-full bg-page/90 px-3 py-1.5 text-xs text-foreground shadow">
                        <div className="h-2 w-2 animate-pulse rounded-full bg-accent" />
                        <span>You</span>
                      </div>
                      <div className="flex items-center gap-2 rounded-full bg-page/90 px-3 py-1.5 text-xs text-foreground shadow">
                        <AlertTriangle className="h-3 w-3 text-alert" />
                        <span>Incident</span>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}

              {selectedIncident && <section className="rounded-xl border border-border bg-page p-3 md:hidden" aria-label="Mission actions">
                <h2 className="mb-2 flex items-center gap-2 text-sm font-bold"><CheckCircle2 className="h-5 w-5 text-accent" />Safety checklist</h2>
                <p className="mb-3 text-xs text-muted">Confirm these points before travelling.</p>
                {selectedIncident.status === "Dispatched" && <div className="mb-4 space-y-2">
                  {[["ppe", "I have the protective equipment needed for this response."], ["scene_safe", "I will not enter an unsafe scene and will wait for official responders if needed."], ["communication", "My phone is charged and I can contact dispatch." ]].map(([key, label]) => <label key={key} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border border-border p-3 text-sm"><input type="checkbox" checked={safetyChecklist[key]} onChange={(event) => setSafetyChecklist((current) => ({ ...current, [key]: event.target.checked }))} className="mt-1 h-4 w-4 accent-success" />{label}</label>)}
                </div>}
                <div className="flex flex-wrap gap-2">
                  {selectedIncident.status === "Dispatched" && <button onClick={() => handleVolunteerProgress("en_route")} disabled={!Object.values(safetyChecklist).every(Boolean)} className="min-h-11 rounded-lg bg-success px-4 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Start travel</button>}
                  {["Dispatched", "En route"].includes(selectedIncident.status) && Number.isFinite(Number(selectedIncident.lat)) && Number.isFinite(Number(selectedIncident.lng)) && <a href={`https://www.google.com/maps/dir/?api=1&destination=${selectedIncident.lat},${selectedIncident.lng}&travelmode=walking`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 py-2 text-sm font-bold">Open navigation</a>}
                  {selectedIncident.status === "En route" && <button onClick={() => handleVolunteerProgress("on_scene")} className="min-h-11 rounded-lg bg-success px-4 py-2 text-sm font-bold text-white">I arrived</button>}
                  {selectedIncident.status === "On scene" && <button onClick={() => handleVolunteerProgress("done")} className="min-h-11 rounded-lg bg-success px-4 py-2 text-sm font-bold text-white">Mark response complete</button>}
                  {["Dispatched", "En route"].includes(selectedIncident.status) && <button onClick={() => handleVolunteerProgress("cannot_reach")} className="min-h-11 rounded-lg border border-warning/40 px-4 py-2 text-sm font-bold text-warning">Can’t reach</button>}
                  {Object.values(safetyChecklist).every(Boolean) && selectedIncident.status === "Dispatched" && <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 size={15} />Checklist complete</span>}
                </div>
              </section>}

              {/* Nearby Requests Header */}
              <div id="active-incidents" className="col-span-full mb-1 flex items-center gap-2">
                <Bell className="w-5 h-5 text-alert" />
                <h2 className="text-xl font-bold">
                  {isActiveRoute
                    ? `My Active Missions (${displayedIncidents.length})`
                    : `Nearby Emergency Alerts (${nearbyIncidents.length})`}
                </h2>
              </div>

              {/* Incident Cards */}
              {displayedIncidents.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="col-span-full rounded-xl border border-border bg-surface p-8 text-center"
                >
                  <p className="text-muted">
                    {isActiveRoute
                      ? "No active missions in progress. Go to Dashboard to accept alerts."
                      : location
                        ? "No active incidents in your area"
                        : "Waiting for GPS..."}
                  </p>
                </motion.div>
              ) : (
                displayedIncidents.map((incident, index) => {
                  const id = incident.id || incident._id;
                  const isAccepted = acceptedIncidentIds.includes(id);
                  return (
                    <motion.div
                      key={id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: index * 0.05 }}
                      whileHover={{ scale: 1.01 }}
                      className="relative group"
                    >
                      <div className="absolute inset-0 bg-gradient-to-r from-red-500/10 to-transparent rounded-3xl blur-xl group-hover:blur-2xl transition-all" />
                      <div
                      className={`relative border rounded-xl p-3 shadow-sm transition-all ${
                          isAccepted
                            ? "cursor-pointer border-success/40 bg-success/10 text-foreground"
                            : "border-border bg-page text-foreground hover:border-accent/50"
                        }`}
                      >
                        <div className="flex justify-between items-start mb-4">
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-2">
                              <span className="text-[10px] font-bold text-alert uppercase tracking-widest bg-alert/10 px-3 py-1 rounded-full">
                                {incident.triage_score ? `${incident.triage_score} ${Number(incident.triage_score) >= 5 ? "Critical" : "Priority"}` : "New response"}
                              </span>
                              <span className="text-[10px] text-muted">
                                {new Date(
                                  incident.created_at,
                                ).toLocaleTimeString()}
                              </span>
                            </div>
                            <h3 className="text-xl font-bold">
                              {incident.type}
                            </h3>
                            <p className="mt-1 flex items-center gap-1 text-xs text-muted">
                              <MapPin className="w-3 h-3" />
                              {incident.location ||
                                getIncidentLocationName(
                                  incident.lat,
                                  incident.lng,
                                )}
                              <span className="mx-1">•</span>
                              <Clock className="w-3 h-3" />
                              {incident.distance
                                ? `${incident.distance.toFixed(1)} km away · about ${Math.max(1, Math.ceil(incident.distance * 3))} min`
                                : "Calculating..."}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-muted">Distance</p>
                            <p className="text-sm font-bold">
                              {incident.distance
                                ? `${incident.distance.toFixed(1)} km`
                                : "--"}
                            </p>
                          </div>
                        </div>

                        {/* Divider */}
                        <div className="my-2 border-t border-border" />

                        {/* Accept Button */}
                        <motion.button
                          whileHover={{ scale: 1.02 }}
                          whileTap={{ scale: 0.98 }}
                          onClick={() => isAccepted ? setSelectedIncident(incident) : handleAcceptIncident(incident)}
                          disabled={false}
                            className={`w-fit min-w-[150px] self-end px-4 py-2.5 rounded-xl text-sm font-bold transition-all flex items-center justify-center gap-2 ${
                            isAccepted
                              ? "bg-[#10B981]/20 text-[#10B981] cursor-default"
                            : "bg-accent text-white hover:bg-accent/90"
                          }`}
                        >
                          {isAccepted ? (
                            <>
                              <Navigation className="w-4 h-4" />
                              View active mission
                            </>
                          ) : (
                            <>
                              <Activity className="w-4 h-4" />
                              ACCEPT
                            </>
                          )}
                        </motion.button>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </motion.div>
          </AnimatePresence>
        )}
        {isAllIncidentsRoute && <section id="all-incidents" className="mt-10 border-t border-border pt-6">
          <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><Bell className="h-5 w-5 text-alert" />All Available Incidents ({allAvailableIncidents.length})</h2>
          {allAvailableIncidents.map((incident) => <button key={incident.id || incident._id} onClick={() => handleAcceptIncident(incident)} className="mb-2 flex w-full items-center justify-between rounded-2xl border border-border bg-surface p-4 text-left hover:border-alert/50"><span><b className="block">{incident.type}</b><small className="text-muted">Available response request</small></span><span className="rounded-lg bg-alert px-3 py-2 text-xs font-bold text-white">Accept</span></button>)}
        </section>}
      </main>
      {isHistoryRoute && <section className="relative z-10 mx-3 rounded-xl border border-border bg-page p-4 shadow-sm sm:p-5 md:mx-0"><div className="mb-4 flex items-center justify-between"><div><p className="text-xs text-muted">Your completed and active responses</p><h2 className="text-lg font-bold">Response history</h2></div><span className="rounded-full bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">{responseHistory.length} responses</span></div>{responseHistory.length ? <div className="grid gap-3 md:grid-cols-2">{responseHistory.map((item) => <article key={item._id} className="rounded-xl border border-border bg-surface p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-mono text-xs text-muted">QR-{String(item._id).slice(-6).toUpperCase()}</p><h3 className="mt-1 font-semibold">{item.type || "Emergency response"}</h3></div><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${item.status === "Resolved" ? "bg-success/15 text-success" : "bg-accent/10 text-accent"}`}>{item.status || "Updated"}</span></div><p className="mt-2 text-xs text-muted">{new Date(item.created_at).toLocaleString()}</p></article>)}</div> : <div className="py-10 text-center"><p className="font-semibold">No responses yet</p><p className="mt-1 text-sm text-muted">Incidents you accept will appear here.</p></div>}</section>}
      {isProfileRoute && <section className="relative z-10 mx-3 grid gap-4 md:mx-0 lg:grid-cols-[minmax(0,1fr)_300px]"><div className="space-y-4 rounded-xl border border-border bg-page p-4 shadow-sm sm:p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-xs text-muted">Registered volunteer</p><h2 className="text-lg font-bold">{profile?.name || "Volunteer profile"}</h2></div><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${profile?.approved ? "bg-success/15 text-success" : "bg-warning/15 text-warning"}`}>{profile?.approved ? "Approved" : "Under review"}</span></div><div className="grid gap-3 sm:grid-cols-2">{[["Full name", profile?.name], ["Email", profile?.email], ["Phone", profile?.phone], ["Availability", isOnline ? "Online" : "Offline"]].map(([label, value]) => <div key={label} className="rounded-lg border border-border bg-surface p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 break-words text-sm font-medium">{value || "Not provided"}</p></div>)}</div><div><h3 className="mb-2 text-sm font-semibold">Approved skills</h3><div className="flex flex-wrap gap-2">{(profile?.approved_skills || []).length ? profile.approved_skills.map((skill) => <span key={skill} className="rounded-full bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent">{skill}</span>) : <span className="text-sm text-muted">No approved skills yet</span>}</div></div><div><h3 className="mb-2 text-sm font-semibold">Credentials</h3><div className="grid gap-2 sm:grid-cols-2">{(profile?.credentials || []).length ? profile.credentials.map((credential, index) => <div key={credential._id || index} className="rounded-lg border border-border p-3 text-sm"><p className="font-medium">{credential.name || credential.title || "Credential"}</p><p className="mt-1 text-xs text-muted">{credential.status || "Submitted for review"}</p></div>) : <p className="text-sm text-muted">No credentials on file.</p>}</div></div></div><aside className="h-fit rounded-xl border border-border bg-page p-4"><h3 className="font-semibold">Response summary</h3><div className="mt-3 grid grid-cols-2 gap-2"><div className="rounded-lg bg-surface p-3"><p className="text-xs text-muted">Responses</p><p className="text-xl font-bold">{stats.accepted}</p></div><div className="rounded-lg bg-surface p-3"><p className="text-xs text-muted">Completion</p><p className="text-xl font-bold">{stats.responseRate}%</p></div></div></aside></section>}
      {selectedIncident && <div className="fixed inset-0 z-[1200] hidden items-center justify-center bg-foreground/55 p-6 backdrop-blur-sm md:flex" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedIncident(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="active-mission-title" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-page shadow-2xl">
          <header className="flex items-center justify-between border-b border-border px-5 py-3">
            <div className="flex min-w-0 items-center gap-3"><span className="rounded-md bg-alert px-2 py-1 text-xs font-bold text-white">{selectedIncident.triage_score || "!"}</span><div><h2 id="active-mission-title" className="truncate text-base font-bold">{String(selectedIncident.id || selectedIncident._id || "").slice(-6).toUpperCase()} · {selectedIncident.type}</h2><p className="text-xs text-muted">{selectedIncident.location || getIncidentLocationName(selectedIncident.lat, selectedIncident.lng)}</p></div></div>
            <button type="button" onClick={() => setSelectedIncident(null)} className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-surface">Close</button>
          </header>
          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[1.15fr_0.85fr]">
            <div className="flex min-h-[320px] flex-col gap-3">
              <div className="flex items-center justify-between rounded-xl border border-accent/30 bg-accent/10 px-3 py-2 text-sm"><span className="font-semibold text-accent">Step: {selectedIncident.status || "Dispatched"}</span><span className="font-mono text-accent">{selectedIncident.eta_minutes ? `ETA ${selectedIncident.eta_minutes} min` : "Active response"}</span></div>
              <div className="min-h-[280px] flex-1 overflow-hidden rounded-xl border border-border bg-surface"><IncidentMap userLocation={location && [location.lat, location.lng]} activeIncident={selectedIncident} showHeatmap={false} className="h-full min-h-[280px] rounded-xl border-0 shadow-none" /></div>
              {Number.isFinite(Number(selectedIncident.lat)) && Number.isFinite(Number(selectedIncident.lng)) && <a href={`https://www.google.com/maps/dir/?api=1&destination=${selectedIncident.lat},${selectedIncident.lng}&travelmode=walking`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-page px-4 text-sm font-semibold text-accent">Open navigation</a>}
            </div>
            <div className="space-y-3">
              {selectedIncident.reporter_phone && <div className="flex items-center justify-between rounded-xl border border-border p-3"><div><p className="text-xs text-muted">Reporter contact (unlocked)</p><p className="font-mono text-sm font-semibold">{selectedIncident.reporter_phone}</p></div><a href={`tel:${selectedIncident.reporter_phone}`} aria-label="Call reporter" className="grid h-10 w-10 place-items-center rounded-lg bg-accent text-white"><Phone size={18} /></a></div>}
              {selectedIncident.status === "Dispatched" && <fieldset className="space-y-2 rounded-xl border border-border bg-surface p-3"><legend className="px-1 text-sm font-bold">Safety checklist</legend>{[["scene_safe", "Scene is safe to approach"], ["ppe", "I have my response kit"], ["communication", "Dispatcher informed"]].map(([key, label]) => <label key={key} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={safetyChecklist[key]} onChange={(event) => setSafetyChecklist((current) => ({ ...current, [key]: event.target.checked }))} className="h-4 w-4 accent-accent" />{label}</label>)}</fieldset>}
              <div className="grid gap-2">
                {selectedIncident.status === "Dispatched" && <button type="button" onClick={() => handleVolunteerProgress("en_route")} disabled={!Object.values(safetyChecklist).every(Boolean)} className="min-h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Start travel</button>}
                {selectedIncident.status === "En route" && <button type="button" onClick={() => handleVolunteerProgress("on_scene")} className="min-h-11 rounded-lg bg-accent px-4 text-sm font-bold text-white">Arrived on scene</button>}
                {selectedIncident.status === "On scene" && <button type="button" onClick={() => handleVolunteerProgress("done")} className="min-h-11 rounded-lg bg-success px-4 text-sm font-bold text-white">Complete response</button>}
                {["Dispatched", "En route"].includes(selectedIncident.status) && <button type="button" onClick={() => handleVolunteerProgress("cannot_reach")} className="min-h-11 rounded-lg border border-alert/30 bg-page px-4 text-sm font-semibold text-alert">Can’t reach</button>}
                <button type="button" onClick={handleNeedHelp} className="min-h-11 rounded-lg border border-warning/30 bg-warning/10 px-4 text-sm font-semibold text-warning">I need help</button>
              </div>
            </div>
          </div>
        </section>
      </div>}
      {locationToast && <div className={`fixed right-4 top-4 z-[10000] rounded-xl border px-4 py-3 text-sm font-bold shadow-2xl ${locationToast.type === "success" ? "border-success/40 bg-success/20 text-success" : "border-alert/40 bg-alert/20 text-alert"}`}>{locationToast.message}</div>}

      {/* Floating Emergency Button */}
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ delay: 0.3 }}
        className="hidden"
      >
        <motion.button
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.9 }}
          className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl backdrop-blur-xl bg-staff-surface border border-staff-border shadow-2xl flex items-center justify-center group hover:border-alert/30 transition-all"
          onClick={() => {
            if (navigator.geolocation) {
              navigator.geolocation.getCurrentPosition(
                (pos) => {
                  setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
                  showLocationToast("success", "Your current location was updated successfully.");
                },
                (err) => {
                  console.error("GPS Error:", err);
                  const message = err.code === 1 ? "Please allow location access in your browser." : "Could not retrieve your current location.";
                  showLocationToast("error", message);
                },
                { enableHighAccuracy: true },
              );
            } else {
              showLocationToast("error", "This browser does not support location services.");
            }
          }}
        >
          <RefreshCw className="w-5 h-5 sm:w-6 sm:h-6 text-muted group-hover:text-alert transition-colors" />
        </motion.button>
        <p className="text-[9px] sm:text-[10px] text-muted mt-1 text-center font-bold">
          GPS Sync
        </p>
      </motion.div>

      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className={`fixed bottom-3 right-3 z-[950] md:hidden ${selectedIncident ? "block" : "hidden"}`}>
        <motion.button whileTap={{ scale: 0.94 }} onClick={handleNeedHelp} disabled={!isOnline} aria-label="I need help" className="flex h-14 w-14 items-center justify-center rounded-2xl border border-alert/50 bg-alert text-white shadow-2xl disabled:opacity-40 sm:h-16 sm:w-16">
          <LifeBuoy className="h-6 w-6" />
        </motion.button>
        <p className="mt-1 text-center text-[9px] font-bold text-alert/80">I need help</p>
      </motion.div>

      {/* Online Toggle - Large Floating Button */}
      <motion.div
        initial={{ y: 100, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.2 }}
        className="hidden"
      >
        <motion.button
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={handleToggleOnline}
          className={`w-full py-4 rounded-2xl backdrop-blur-xl border shadow-2xl font-bold text-lg flex items-center justify-center gap-3 transition-all ${
            isOnline
              ? "bg-[#10B981]/20 border-[#10B981]/30 text-[#10B981] hover:bg-[#10B981]/30"
              : "bg-surface border-border text-muted hover:border-muted"
          }`}
        >
          {isOnline ? (
            <>
              <Circle className="w-5 h-5 fill-current animate-pulse" />
              AVAILABLE
              <span className="text-xs font-normal text-muted">
                Tap to Go Offline
              </span>
            </>
          ) : (
            <>
              <WifiOff className="w-5 h-5" />
              OFF DUTY
              <span className="text-xs font-normal text-muted">
                Go Online
              </span>
            </>
          )}
        </motion.button>
      </motion.div>
    </div>
  );
};
