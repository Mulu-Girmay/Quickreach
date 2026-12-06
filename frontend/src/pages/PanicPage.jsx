import React, { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import {
  ShieldAlert,
  Phone,
  Navigation,
  Info,
  Video,
  Heart,
  CheckCircle,
  MessageCircle,
  MapPin,
  Clock,
  AlertTriangle,
  Radio,
  Send,
  PhoneCall,
  User,
  Hospital,
  FileText,
  Check,
  Circle,
  Loader,
  Truck,
  Ambulance,
  ChevronRight,
  RefreshCw,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { IncidentMap } from "../components/IncidentMap";
import { apiFetch } from "../lib/api";
import { connectSocket } from "../lib/socket";
import { VideoSOSModal } from "../components/VideoSOSModal";
import { EmergencyChat } from "../components/EmergencyChat";
import { AlertSubmissionError, submitPublicAlert } from "../features/alert/api";
import { removeQueuedAlert } from "../features/alert/offlineQueue";

const DISPATCH_ALERT_URL =
  "https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3";

export const PanicPage = () => {
  const [activeIncident, setActiveIncident] = useState(null);
  const [incidentAccessToken, setIncidentAccessToken] = useState(null);
  const [location, setLocation] = useState(null);
  const [landmark, setLandmark] = useState("");
  const [incidentType, setIncidentType] = useState("Unsure");
  const [officialNumbers, setOfficialNumbers] = useState({});
  const [smsFallbackNumber, setSmsFallbackNumber] = useState("");
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [submissionAttempts, setSubmissionAttempts] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancelSeconds, setCancelSeconds] = useState(0);
  const [showVideoSOS, setShowVideoSOS] = useState(false);
  const [isCitizenChatOpen, setIsCitizenChatOpen] = useState(false);
  const dispatchAlertRef = useRef(null);
  const seenDispatcherMessageIdsRef = useRef(new Set());
  const locationRef = useRef(null);
  const lastIncidentStatusRef = useRef(null);
  const lastLocationRefinementAtRef = useRef(0);
  const [isMuted, setIsMuted] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const messagesEndRef = useRef(null);

  const [incidentStatus, setIncidentStatus] = useState(null);
  const [messages, setMessages] = useState([]);
  const [responderLocation, setResponderLocation] = useState(null);
  const [eta, setEta] = useState(null);
  const [distance, setDistance] = useState(null);
  const [volunteerName, setVolunteerName] = useState(null);
  const [hospitalName, setHospitalName] = useState(null);
  const [timeline, setTimeline] = useState([
    { label: "Alert Sent", completed: false },
    { label: "Dispatcher Assigned", completed: false },
    { label: "Volunteer Accepted", completed: false },
    { label: "En Route", completed: false, active: false },
    { label: "Arrived", completed: false },
    { label: "Resolved", completed: false },
  ]);

  const videoRoomName = activeIncident?.id
    ? `quickreach-incident-${activeIncident.id}`
    : "";
  const numberKey = incidentType === "Fire" ? "fire" : incidentType === "Crime or threat" ? "police" : "health";
  const callNumber = officialNumbers[numberKey] || officialNumbers.general || "";
  const smsBody = encodeURIComponent(`HELP ${incidentType}${location ? ` at ${location.lat.toFixed(5)},${location.lng.toFixed(5)}` : landmark ? ` near ${landmark}` : " — location unconfirmed"}`);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  useEffect(() => {
    apiFetch("/api/settings/public", { auth: false })
      .then((settings) => {
        setOfficialNumbers(settings.official_numbers || {});
        setSmsFallbackNumber(settings.sms_fallback_number || "");
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const id = activeIncident?.id || activeIncident?._id;
    const end = activeIncident?.cancel_window_ends_at ? new Date(activeIncident.cancel_window_ends_at).getTime() : null;
    if (!id || !end) { setCancelSeconds(0); return undefined; }
    const update = () => setCancelSeconds(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [activeIncident?.id, activeIncident?._id, activeIncident?.cancel_window_ends_at]);

  useEffect(() => {
    const onAlertSynced = (event) => {
      if (!activeIncident?.queued || event.detail?.client_request_id !== activeIncident.client_request_id) return;
      const response = event.detail.response || {};
      const incident = response.incident || response;
      if (incident._id && !incident.id) incident.id = String(incident._id);
      setActiveIncident(incident);
      setIncidentAccessToken(response.incident_access_token || null);
      setSubmissionMessage(response.message || "Your alert was sent after the connection returned.");
    };
    window.addEventListener("quickreach-alert-synced", onAlertSynced);
    return () => window.removeEventListener("quickreach-alert-synced", onAlertSynced);
  }, [activeIncident?.queued, activeIncident?.client_request_id]);

  const getOrCreateReporterId = () => {
    const key = "quickreach_reporter_id";
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `WEB-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
    localStorage.setItem(key, created);
    return created;
  };

  const resetIncidentView = () => {
    setActiveIncident(null);
    setIncidentAccessToken(null);
    setSubmissionMessage("");
    setSubmissionAttempts(0);
    setMessages([]);
    setResponderLocation(null);
    setIncidentStatus(null);
    setIsCitizenChatOpen(false);
    setEta(null);
    setDistance(null);
    setVolunteerName(null);
    setHospitalName(null);
    setTimeline([
      { label: "Alert Sent", completed: false },
      { label: "Dispatcher Assigned", completed: false },
      { label: "Volunteer Accepted", completed: false },
      { label: "En Route", completed: false, active: false },
      { label: "Arrived", completed: false },
      { label: "Resolved", completed: false },
    ]);
  };

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const nextLocation = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          location_accuracy: position.coords.accuracy,
        };
        locationRef.current = nextLocation;
        setLocation(nextLocation);
      },
      (error) => console.error(error),
      { enableHighAccuracy: true },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    const incidentId = activeIncident?.id || activeIncident?._id;
    if (!incidentId || activeIncident?.queued || !location) return;
    const createdAt = new Date(activeIncident.created_at || Date.now()).getTime();
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > 2 * 60 * 1000) return;
    if (Date.now() - lastLocationRefinementAtRef.current < 10000) return;
    lastLocationRefinementAtRef.current = Date.now();
    apiFetch(`/api/incidents/${incidentId}/location`, {
      method: "POST",
      auth: false,
      headers: incidentAccessToken ? { "x-incident-token": incidentAccessToken } : undefined,
      body: { lat: location.lat, lng: location.lng, location_source: "gps_refined", location_accuracy: location.location_accuracy },
    }).then((response) => {
      setActiveIncident((current) => current && String(current.id || current._id) === String(incidentId)
        ? { ...current, ...(response.incident || {}), lat: location.lat, lng: location.lng, location_source: "gps_refined" }
        : current);
    }).catch((error) => console.error("Location refinement failed:", error.message));
  }, [location, activeIncident?.queued, activeIncident?.id, activeIncident?._id, activeIncident?.created_at, incidentAccessToken]);

  useEffect(() => {
    const incidentId = activeIncident?.id || activeIncident?._id;
    if (!incidentId) return;

    const incidentToken =
      incidentAccessToken || activeIncident?.id || activeIncident?._id;
    const socket = connectSocket();

    const addMessage = (text) => {
      setMessages((prev) => [
        ...prev,
        { time: new Date().toLocaleTimeString(), text },
      ]);
    };

    const applyIncidentUpdate = (nextIncident) => {
      if (!nextIncident) return;

      const newStatus = nextIncident.status;
      const previousStatus = lastIncidentStatusRef.current;
      setIncidentStatus(newStatus);
      setActiveIncident((prev) => ({ ...prev, ...nextIncident }));
      lastIncidentStatusRef.current = newStatus;

      if (nextIncident.assigned_volunteer_name) {
        setVolunteerName(nextIncident.assigned_volunteer_name);
      }
      if (nextIncident.nearestFacility || nextIncident.hospital_name) {
        setHospitalName(nextIncident.nearestFacility || nextIncident.hospital_name);
      }

      if (newStatus !== previousStatus) {
        const timelineIndex = { Acknowledged: 1, Dispatched: 2, "En route": 3, "On scene": 4, Resolved: 5 }[newStatus];
        if (timelineIndex !== undefined) {
          setTimeline((prev) => prev.map((item, index) => ({
            ...item,
            completed: index <= timelineIndex || newStatus === "Resolved",
            active: index === timelineIndex + 1 && newStatus !== "Resolved",
          })));
        }
        const statusMessages = {
          Acknowledged: "A dispatcher has taken ownership of your alert.",
          Dispatched: "A responder accepted your incident. Help is being coordinated.",
          "En route": "Your responder is travelling to your location.",
          "On scene": "Your responder has arrived.",
          Resolved: "Your incident was marked resolved. Stay safe.",
          Cancelled: "Your alert was cancelled.",
          "False alarm": "Dispatch confirmed this as a false alarm.",
        };
        if (statusMessages[newStatus]) addMessage(statusMessages[newStatus]);
        if (newStatus === "Dispatched" && dispatchAlertRef.current && !isMuted) {
          dispatchAlertRef.current.volume = 0.8;
          dispatchAlertRef.current.play().catch(() => {});
        }
      }
    };

    const syncIncident = async () => {
      try {
        const payload = await apiFetch(`/api/incidents/${incidentId}`, {
          auth: false,
          headers: incidentToken
            ? { "x-incident-token": incidentToken }
            : undefined,
        });
        applyIncidentUpdate(payload.incident);
      } catch (error) {
        console.error("Incident status sync failed:", error.message);
      }
      try {
        const tracking = await apiFetch(`/api/incidents/${incidentId}/responder`, {
          auth: false,
          headers: incidentToken ? { "x-incident-token": incidentToken } : undefined,
        });
        if (tracking.responder) {
          const responder = tracking.responder;
          setResponderLocation(Number.isFinite(Number(responder.lat)) && Number.isFinite(Number(responder.lng))
            ? { lat: Number(responder.lat), lng: Number(responder.lng) }
            : null);
          setVolunteerName(responder.name || null);
          setDistance(responder.distance_km == null ? null : Number(responder.distance_km).toFixed(1));
          setEta(responder.estimated_eta_minutes ?? null);
        } else {
          setResponderLocation(null);
          setVolunteerName(null);
          setDistance(null);
          setEta(null);
        }
      } catch (error) {
        console.error("Responder tracking sync failed:", error.message);
      }
    };

    const loadDispatcherMessages = async () => {
      try {
        const payload = await apiFetch(`/api/messages/${incidentId}`, {
          auth: false,
          headers: incidentToken
            ? { "x-incident-token": incidentToken }
            : undefined,
        });
        (payload.messages || []).forEach((msg) => {
          if (!msg || msg.sender !== "dispatcher") return;
          const messageId = msg.id || msg._id;
          if (messageId && seenDispatcherMessageIdsRef.current.has(messageId)) {
            return;
          }
          if (messageId) {
            seenDispatcherMessageIdsRef.current.add(messageId);
          }
          setMessages((prev) => [
            ...prev,
            {
              time: new Date(msg.created_at || Date.now()).toLocaleTimeString(),
              text: msg.message,
            },
          ]);
        });
      } catch (error) {
        console.error("Load dispatcher messages failed:", error.message);
      }
    };

    const handleIncidentChannelUpdate = (nextIncident) => {
      if (!nextIncident) return;
      if (
        String(nextIncident.id || nextIncident._id || "") !== String(incidentId)
      ) {
        return;
      }
      applyIncidentUpdate(nextIncident);
    };

    const handleMessageChannelUpdate = (msg) => {
      if (!msg || msg.sender !== "dispatcher") return;
      const messageId = msg.id || msg._id;
      if (messageId && seenDispatcherMessageIdsRef.current.has(messageId))
        return;
      if (messageId) seenDispatcherMessageIdsRef.current.add(messageId);
      setMessages((prev) => [
        ...prev,
        {
          time: new Date(msg.created_at || Date.now()).toLocaleTimeString(),
          text: msg.message,
        },
      ]);
    };

    const handleResponderLocation = (event) => {
      if (!event || String(event.incidentId || "") !== String(incidentId)) return;
      const lat = Number(event.lat);
      const lng = Number(event.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      setResponderLocation({ lat, lng });
      const R = 6371;
      const incidentLat = Number(activeIncident.lat);
      const incidentLng = Number(activeIncident.lng);
      if (Number.isFinite(incidentLat) && Number.isFinite(incidentLng)) {
        const dLat = ((incidentLat - lat) * Math.PI) / 180;
        const dLng = ((incidentLng - lng) * Math.PI) / 180;
        const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat * Math.PI) / 180) * Math.cos((incidentLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
        const km = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        setDistance(km.toFixed(1));
        setEta(Math.max(1, Math.ceil(km * 3)));
      }
    };

    addMessage("🆘 SOS sent. Waiting for a dispatcher to respond...");
    setIncidentStatus(activeIncident.status);
    lastIncidentStatusRef.current = activeIncident.status;

    // Mark "Alert Sent" as done immediately
    setTimeline((prev) => {
      const next = [...prev];
      next[0] = { ...next[0], completed: true };
      next[1] = { ...next[1], active: true };
      return next;
    });

    // Join the incident room so the server pushes events to this citizen socket
    socket.emit("join-incident", { incidentId, token: incidentToken }, (ack) => {
      if (!ack?.ok) console.warn("[Socket] join-incident failed:", ack?.error);
    });

    socket.on(`incident-${incidentId}`, handleIncidentChannelUpdate);
    socket.on("incident-updated", handleIncidentChannelUpdate);
    socket.on(`message-${incidentId}`, handleMessageChannelUpdate);
    socket.on("responder-location", handleResponderLocation);

    syncIncident();
    loadDispatcherMessages();
    const statusPoll = window.setInterval(syncIncident, 10000);

    return () => {
      socket.off(`incident-${incidentId}`, handleIncidentChannelUpdate);
      socket.off("incident-updated", handleIncidentChannelUpdate);
      socket.off(`message-${incidentId}`, handleMessageChannelUpdate);
      socket.off("responder-location", handleResponderLocation);
      window.clearInterval(statusPoll);
    };
  }, [activeIncident?.id, activeIncident?._id, incidentAccessToken]);

  const handlePanic = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const reporterId = getOrCreateReporterId();
      setSubmissionMessage("Sending your alert…");
      setSubmissionAttempts(0);
      const response = await submitPublicAlert({
          type: incidentType,
          lat: location?.lat ?? null,
          lng: location?.lng ?? null,
          reporter_phone: reporterId,
          description: "Panic Button Pressed",
          source: "web",
          location_source: location ? "gps" : "unconfirmed",
          location_accuracy: location?.location_accuracy,
          location_landmark: landmark.trim(),
        }, (attempt) => setSubmissionAttempts(attempt));

      if (response.queued) {
        setActiveIncident({ queued: true, client_request_id: response.client_request_id, type: incidentType });
        setSubmissionMessage("Your alert is safely queued and will be sent when the connection returns. Use SMS or call an official number if you need help now.");
        return;
      }

      const incidentData = response.incident || response;
      if (incidentData._id && !incidentData.id) {
        incidentData.id = String(incidentData._id);
      }
      if (incidentData.assigned_volunteer_name) {
        setVolunteerName(incidentData.assigned_volunteer_name);
      }
      if (response.nearestFacility) {
        setHospitalName(response.nearestFacility);
      }
      setActiveIncident(incidentData);
      setIncidentStatus(incidentData.status || "Pending");
      setIncidentAccessToken(response.incident_access_token || null);
      setIsCitizenChatOpen(true);
      setSubmissionMessage(response.message || "Alert received. Help is being notified.");
    } catch (err) {
      console.error("Panic failed:", err);
      setSubmissionMessage(err instanceof AlertSubmissionError
        ? "We’re still trying to send your alert. You can use SMS or call an official number now."
        : (err.message || "Could not send the alert. Use SMS or call an official number."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseIncidentView = () => {
    if (activeIncident?.status === "Resolved" || ["Cancelled", "False alarm"].includes(activeIncident?.status)) resetIncidentView();
  };

  const handleCancelIncident = async (reason) => {
    if (activeIncident?.queued) {
      await removeQueuedAlert(activeIncident.client_request_id);
      setSubmissionMessage("The queued alert was removed.");
      setActiveIncident(null);
      return;
    }
    const incidentId = activeIncident?.id || activeIncident?._id;
    if (!incidentId) return;
    try {
      const response = await apiFetch(`/api/incidents/${incidentId}/cancel`, {
        method: "POST",
        auth: false,
        headers: incidentAccessToken ? { "x-incident-token": incidentAccessToken } : undefined,
        body: { reason },
      });
      if (response.review_requested) {
        setSubmissionMessage("Your false-alarm request was sent to dispatch for review. Your alert remains visible until dispatch confirms.");
      } else {
        setActiveIncident(response.incident);
        setIncidentStatus(response.incident.status);
        setSubmissionMessage(reason === "no_longer_needed" ? "Dispatch has been notified that help is no longer needed." : "The alert was cancelled during the 5-second window.");
      }
    } catch (error) {
      setSubmissionMessage(error.message || "Could not update the alert. Please contact dispatch.");
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#020617] via-[#0F172A] to-[#020617] text-white font-sans overflow-x-hidden">
      {/* Background decorative elements */}
      <div className="fixed inset-0 pointer-events-none">
        <div className="absolute top-[-50%] right-[-20%] w-[600px] h-[600px] bg-red-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-[-30%] left-[-10%] w-[400px] h-[400px] bg-cyan-500/5 rounded-full blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-red-500/3 rounded-full blur-3xl" />
      </div>

      {/* Header */}
      <header className="relative z-10 backdrop-blur-xl bg-transparent  p-4 ml-25  ">
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-500/20 to-red-600/10 border border-red-500/20 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5 text-red-500" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">QuickReach</h1>
              <span className="text-xs text-[#94A3B8]">SOS Emergency</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMuted(!isMuted)}
              className="p-2 rounded-xl backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] hover:border-white/20 transition-colors"
            >
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-[#94A3B8]" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#94A3B8]" />
              )}
            </button>
            {callNumber && <a href={`tel:${callNumber}`} className="bg-red-600 hover:bg-red-500 text-white px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-2 transition-all"><PhoneCall className="w-4 h-4" />Call {callNumber}</a>}
          </div>
        </div>
      </header>

      <main className="relative z-10 p-4">
        {!activeIncident ? (
          // Initial State - SOS Button
          <div className="flex flex-col items-center justify-center min-h-[70vh] gap-6">
            <div className="text-center">
              <h2 className="text-3xl font-bold mb-2">Emergency SOS</h2>
              <p className="text-[#94A3B8]">
                Press the button below for immediate help
              </p>
            </div>

            <label className="w-full max-w-md text-left text-xs font-bold text-slate-400">Landmark or area (optional)
              <input value={landmark} onChange={(event) => setLandmark(event.target.value)} maxLength={240} placeholder="For example, Bole or near the main market" className="mt-1 min-h-12 w-full rounded-xl border border-white/10 bg-slate-900 px-4 text-sm text-white outline-none focus:border-red-500" />
            </label>

            <div className="grid grid-cols-2 gap-2 w-full max-w-md sm:grid-cols-3">
              {["Medical", "Fire", "Crime or threat", "Accident", "Disaster", "Unsure"].map((type) => (
                <button
                  key={type}
                  onClick={() => setIncidentType(type)}
                  className={`p-3 rounded-2xl border-2 font-bold text-xs transition-all ${incidentType === type
                    ? "border-red-500 bg-red-500/10 text-red-400"
                    : "border-[rgba(255,255,255,0.08)] text-[#94A3B8] hover:border-[rgba(255,255,255,0.2)]"
                    }`}
                >
                  <span className="block text-xl mb-1">
                    {type === "Medical" && "🏥"}
                    {type === "Fire" && "🔥"}
                    {type === "Crime or threat" && "🚔"}
                    {type === "Accident" && "🚗"}
                    {type === "Disaster" && "⚠️"}
                    {type === "Unsure" && "❔"}
                  </span>
                  {type}
                </button>
              ))}
            </div>

            <button
              onClick={handlePanic}
              disabled={isSubmitting}
              className="relative w-48 h-48 rounded-full bg-gradient-to-br from-red-600 to-red-700 shadow-2xl shadow-red-500/30 flex flex-col items-center justify-center gap-1 hover:scale-105 active:scale-95 transition-all"
            >
              <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.1)_0%,transparent_70%)]" />
              <ShieldAlert className="h-16 w-16 animate-pulse text-white drop-shadow-lg" />
              <span className="text-3xl font-black tracking-widest text-white drop-shadow-lg">
                SOS
              </span>
              <span className="text-xs font-medium text-white/80 uppercase tracking-wide">
                Press for Help
              </span>
              {!location && (
                <div className="pointer-events-none absolute inset-0 rounded-full backdrop-blur-sm bg-black/50 flex items-center justify-center">
                  <span className="text-white font-bold text-xs">
                    📍 No GPS yet — alert still sends
                  </span>
                </div>
              )}
            </button>

            {location && (
              <div className="text-xs text-[#94A3B8] text-center">
                <MapPin className="w-3 h-3 inline mr-1" />
                Location acquired • Ready to send
              </div>
            )}
            {submissionMessage && <p role="status" className="w-full max-w-md rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">{submissionMessage}{submissionAttempts > 0 && <span className="block text-xs text-amber-200">Attempt {submissionAttempts} failed; retrying safely.</span>}</p>}
            {(submissionAttempts >= 2 || !navigator.onLine) && <div className="flex flex-wrap justify-center gap-2">{smsFallbackNumber && <a className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200" href={`sms:${smsFallbackNumber}?body=${smsBody}`}>Send SMS to {smsFallbackNumber}</a>}{callNumber && <a className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-bold text-red-200" href={`tel:${callNumber}`}>Call {callNumber}</a>}</div>}
            {officialNumbers && Object.entries(officialNumbers).filter(([key, value]) => key !== "general" && value).length > 0 && <nav aria-label="Official emergency numbers" className="grid w-full max-w-md grid-cols-2 gap-2">{Object.entries(officialNumbers).filter(([key, value]) => key !== "general" && value).map(([key, value]) => <a key={key} href={`tel:${value}`} className="rounded-lg border border-white/10 px-3 py-2 text-center text-xs font-semibold text-slate-300">{key}: {value}</a>)}</nav>}
          </div>
        ) : activeIncident.queued ? (
          <section className="mx-auto max-w-xl rounded-3xl border border-amber-400/30 bg-slate-900 p-6 text-center">
            <h2 className="text-2xl font-bold">Alert waiting for a connection</h2>
            <p role="status" className="mt-3 text-sm text-slate-300">{submissionMessage || "Your alert is stored on this device and will be sent when you reconnect."}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button onClick={() => handleCancelIncident("no_longer_needed")} className="min-h-11 rounded-xl border border-white/20 px-4 py-2 text-sm font-bold">Remove queued alert</button>
              {smsFallbackNumber && <a href={`sms:${smsFallbackNumber}?body=${smsBody}`} className="min-h-11 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold">Send SMS to {smsFallbackNumber}</a>}
              {callNumber && <a href={`tel:${callNumber}`} className="min-h-11 rounded-xl bg-red-600 px-4 py-3 text-sm font-bold">Call {callNumber}</a>}
            </div>
          </section>
        ) : (
          // Active Incident View
          <div className="flex gap-4 items-start ml-25" >
            <div className="flex-1 space-y-4 min-w-0">
              {/* Status Header */}
              <div className="backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-red-400 uppercase tracking-widest bg-red-400/10 px-3 py-1 rounded-full">
                        {incidentType} Emergency
                      </span>
                      <span className="text-xs text-[#94A3B8]">•</span>
                      <span className="text-xs text-[#94A3B8]">
                        {activeIncident?.id ? `QR-${String(activeIncident.id).slice(-5).toUpperCase()}` : ""}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center gap-4">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                        <span className="text-sm font-semibold text-[#10B981]">
                          {incidentStatus === "Acknowledged" ? "Dispatcher assigned"
                            : incidentStatus === "Dispatched" ? "Responder accepted"
                              : incidentStatus === "En route" ? "Responder en route"
                                : incidentStatus === "On scene" ? "Responder arrived"
                                  : incidentStatus === "Resolved" ? "Incident resolved"
                                    : incidentStatus === "Cancelled" ? "Alert cancelled"
                                      : incidentStatus === "False alarm" ? "False alarm confirmed"
                                        : "Waiting for Dispatcher"}
                        </span>
                      </div>
                      {eta && (
                        <div className="flex items-center gap-1.5 text-sm text-[#94A3B8]">
                          <Clock className="w-4 h-4" />
                          <span>ETA: <strong className="text-white">{eta} min</strong></span>
                          {distance && (
                            <span className="text-xs text-slate-400">
                              ({distance} km away)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {(["Resolved", "Cancelled", "False alarm"].includes(incidentStatus)) && <button onClick={handleCloseIncidentView} className="min-h-11 rounded-lg border border-white/20 px-3 text-xs font-bold text-slate-300 hover:text-white">Close</button>}
                </div>
              </div>

              {submissionMessage && <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">{submissionMessage}</p>}
              {!(["Resolved", "Cancelled", "False alarm"].includes(incidentStatus)) && <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-slate-900/70 p-4" aria-label="Alert cancellation options">
                {cancelSeconds > 0
                  ? <button onClick={() => handleCancelIncident("false_alarm")} className="min-h-11 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold">Cancel alert · {cancelSeconds}s left</button>
                  : <><button onClick={() => handleCancelIncident("no_longer_needed")} className="min-h-11 rounded-xl border border-white/20 px-4 py-2 text-sm font-bold">No longer needed</button><button onClick={() => handleCancelIncident("false_alarm")} className="min-h-11 rounded-xl border border-amber-400/40 px-4 py-2 text-sm font-bold text-amber-200">Request false-alarm review</button></>}
                {smsFallbackNumber && <a href={`sms:${smsFallbackNumber}?body=${smsBody}`} className="min-h-11 rounded-xl border border-emerald-500/40 px-4 py-2 text-sm font-bold text-emerald-200">SMS fallback</a>}
                {callNumber && <a href={`tel:${callNumber}`} className="min-h-11 rounded-xl border border-red-500/40 px-4 py-2 text-sm font-bold text-red-200">Call {callNumber}</a>}
              </section>}

              {/* Map */}
              <div
                className={`backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl overflow-hidden transition-all duration-300 ${mapExpanded ? "fixed inset-4 z-50" : ""}`}
              >
                {mapExpanded && (
                  <div className="absolute top-4 right-4 z-10">
                    <button
                      onClick={() => setMapExpanded(false)}
                      className="p-2 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 hover:bg-black/70 transition-colors"
                    >
                      <Minimize2 className="w-5 h-5 text-white" />
                    </button>
                  </div>
                )}
                <div
                  className={`relative ${mapExpanded ? "h-full" : "h-[300px]"}`}
                >
                  {activeIncident.lat != null && activeIncident.lng != null
                    ? <IncidentMap
                      userLocation={location && [location.lat, location.lng]}
                      activeIncident={activeIncident}
                      ambulanceLocation={responderLocation && [responderLocation.lat, responderLocation.lng]}
                      className="h-full rounded-3xl border-0 shadow-none"
                    />
                    : <div className="grid h-full place-items-center bg-slate-900 p-6 text-center text-sm text-amber-100"><div><MapPin className="mx-auto mb-2 h-8 w-8" /><p>Location not confirmed yet.</p><p className="mt-1 text-slate-300">{activeIncident.location_landmark || "Dispatch will contact you to confirm the location."}</p></div></div>}
                  <button
                    onClick={() => setMapExpanded(!mapExpanded)}
                    className="absolute top-4 left-4 p-2 rounded-xl bg-black/50 backdrop-blur-sm border border-white/10 hover:bg-black/70 transition-colors"
                  >
                    <Maximize2 className="w-4 h-4 text-white" />
                  </button>
                  <div className="absolute bottom-4 left-4 right-4 flex justify-between items-center">
                    <div className="flex items-center gap-2 text-xs bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
                      <div className="w-2 h-2 bg-[#10B981] rounded-full animate-pulse" />
                      <span className="text-white">📍 You</span>
                    </div>
                    {activeIncident && (
                      <div className="flex items-center gap-2 text-xs bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full">
                        <Ambulance className="w-3 h-3 text-red-500" />
                        <span className="text-white">🚑 Volunteer</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Volunteer & Hospital Info */}
              <div className="grid grid-cols-2 gap-4">
                <div className="backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl p-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-500/20 to-blue-600/10 border border-blue-500/20 flex items-center justify-center">
                      <User className="w-6 h-6 text-blue-400" />
                    </div>
                    <div>
                      <p className="text-xs text-[#94A3B8]">Volunteer</p>
                      <p className="text-sm font-bold">{volunteerName || "Awaiting assignment..."}</p>
                    </div>
                  </div>
                </div>
                <div className="backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl p-5">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-green-500/20 to-green-600/10 border border-green-500/20 flex items-center justify-center">
                      <Hospital className="w-6 h-6 text-green-400" />
                    </div>
                    <div>
                      <p className="text-xs text-[#94A3B8]">Hospital</p>
                      <p className="text-sm font-bold">{hospitalName || "Calculating nearest..."}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Timeline */}
              <div className="backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl p-6">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#94A3B8] mb-4">
                  Emergency Timeline
                </h3>
                <div className="space-y-3">
                  {timeline.map((item, index) => (
                    <div key={index} className="flex items-center gap-3">
                      <div className="relative flex items-center justify-center">
                        {item.completed ? (
                          <div className="w-6 h-6 rounded-full bg-[#10B981]/20 border border-[#10B981] flex items-center justify-center">
                            <Check className="w-3 h-3 text-[#10B981]" />
                          </div>
                        ) : item.active ? (
                          <div className="w-6 h-6 rounded-full bg-red-500/20 border border-red-500 flex items-center justify-center animate-pulse">
                            <Loader className="w-3 h-3 text-red-500 animate-spin" />
                          </div>
                        ) : (
                          <div className="w-6 h-6 rounded-full border border-[rgba(255,255,255,0.1)] flex items-center justify-center">
                            <Circle className="w-3 h-3 text-[#94A3B8]" />
                          </div>
                        )}
                        {index < timeline.length - 1 && (
                          <div
                            className={`absolute top-6 w-0.5 h-4 ${item.completed
                              ? "bg-[#10B981]/30"
                              : "bg-[rgba(255,255,255,0.05)]"
                              }`}
                          />
                        )}
                      </div>
                      <div>
                        <p
                          className={`text-sm font-medium ${item.completed
                            ? "text-[#10B981]"
                            : item.active
                              ? "text-white"
                              : "text-[#94A3B8]"
                            }`}
                        >
                          {item.label}
                        </p>
                      </div>
                      {item.active && (
                        <span className="ml-auto text-xs text-red-400 animate-pulse">
                          ● In Progress
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Dispatcher Messages */}
              <div className="backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] rounded-3xl p-6">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#94A3B8] mb-4 flex items-center gap-2">
                  <Radio className="w-3 h-3 text-red-400" />
                  Dispatcher Updates
                  <span className="ml-auto text-[10px] text-[#94A3B8]/60">
                    {messages.length} messages
                  </span>
                </h3>
                <div className="max-h-40 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
                  {messages.map((msg, idx) => (
                    <div
                      key={idx}
                      className="flex gap-3 text-sm animate-fadeIn"
                      style={{ animationDelay: `${idx * 0.05}s` }}
                    >
                      <span className="text-[#94A3B8] font-mono text-xs whitespace-nowrap flex-shrink-0">
                        {msg.time}
                      </span>
                      <span className="text-white/80 break-words">
                        {msg.text}
                      </span>
                    </div>
                  ))}
                  {messages.length === 0 && (
                    <span className="text-[#94A3B8] italic text-sm">
                      Connecting to dispatch...
                    </span>
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </div>

              {/* Action Buttons */}
              <div className="grid grid-cols-4 gap-3">
                <button
                  onClick={() => setIsCitizenChatOpen(true)}
                  disabled={!activeIncident}
                  className="p-4 rounded-2xl backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] hover:border-white/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex flex-col items-center gap-1"
                >
                  <MessageCircle className="w-5 h-5 text-blue-400" />
                  <span className="text-xs text-[#94A3B8]">Chat</span>
                </button>
                <button
                  onClick={() => setShowVideoSOS(true)}
                  disabled={!activeIncident}
                  className="p-4 rounded-2xl backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] hover:border-white/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex flex-col items-center gap-1"
                >
                  <Video className="w-5 h-5 text-red-400" />
                  <span className="text-xs text-[#94A3B8]">Video</span>
                </button>

                <Link
                  to="/first-aid"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-2xl backdrop-blur-xl bg-[rgba(15,23,42,0.65)] border border-[rgba(255,255,255,0.08)] hover:border-white/20 transition-all flex flex-col items-center gap-1"
                >
                  <Heart className="w-5 h-5 text-pink-400" />
                  <span className="text-xs text-[#94A3B8]">First Aid</span>
                </Link>

                {callNumber && <a
                  href={`tel:${callNumber}`}
                  className="p-4 rounded-2xl bg-red-600 hover:bg-red-500 transition-all flex flex-col items-center gap-1"
                >
                  <PhoneCall className="w-5 h-5 text-white" />
                  <span className="text-xs text-white">Call {callNumber}</span>
                </a>}
              </div>
            </div>

            {/* Chat Panel */}
            {isCitizenChatOpen && (
              <div className="w-80 shrink-0 sticky top-4 h-[600px]">
                <EmergencyChat
                  incidentId={activeIncident?.id}
                  senderType="citizen"
                  isOpen={!!activeIncident?.id}
                  onClose={() => setIsCitizenChatOpen(false)}
                  requireAuth={false}
                  publicIncidentToken={incidentAccessToken}
                  inline
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Modals */}
      {showVideoSOS && (
        <VideoSOSModal
          onClose={() => setShowVideoSOS(false)}
          roomName={videoRoomName}
          displayName="Citizen"
        />
      )}

      <audio ref={dispatchAlertRef} src={DISPATCH_ALERT_URL} preload="auto" />
      <style>{styles}</style>
    </div>
  );
};

const styles = `
  .custom-scrollbar::-webkit-scrollbar {
    width: 4px;
  }
  .custom-scrollbar::-webkit-scrollbar-track {
    background: rgba(255, 255, 255, 0.05);
    border-radius: 10px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb {
    background: rgba(255, 255, 255, 0.15);
    border-radius: 10px;
  }
  .custom-scrollbar::-webkit-scrollbar-thumb:hover {
    background: rgba(255, 255, 255, 0.25);
  }
  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .animate-fadeIn {
    animation: fadeIn 0.3s ease-out forwards;
  }
`;
