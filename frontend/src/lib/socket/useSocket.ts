import { useEffect, useRef } from "react";
import type { Socket } from "socket.io-client";
import { getSocket } from "../socket";
import { apiRequest } from "../api/client";
import { useUiStore } from "../../app/uiStore";

const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000];
const POLL_AFTER_MS = 10000;
const POLL_INTERVAL_MS = 5000;

type SocketEvent = {
  created_at?: string;
  at?: string;
  [key: string]: unknown;
};

type EventResponse = {
  events?: SocketEvent[];
};

export interface UseSocketOptions {
  enabled?: boolean;
  incidentId?: string;
  incidentToken?: string;
  onEvent?: (event: string, payload: unknown) => void;
  onMissedEvents?: (events: SocketEvent[]) => void;
}

export function useSocket({
  enabled = true,
  incidentId,
  incidentToken,
  onEvent,
  onMissedEvents,
}: UseSocketOptions = {}) {
  const onEventRef = useRef(onEvent);
  const onMissedEventsRef = useRef(onMissedEvents);
  const setConnection = useUiStore((state) => state.setConnection);

  useEffect(() => {
    onEventRef.current = onEvent;
    onMissedEventsRef.current = onMissedEvents;
  }, [onEvent, onMissedEvents]);

  useEffect(() => {
    if (!enabled) return;
    const socket = getSocket() as Socket;
    let retryIndex = 0;
    let reconnectTimer: number | undefined;
    let fallbackTimer: number | undefined;
    let pollTimer: number | undefined;
    let lastEventAt = new Date().toISOString();
    let wasDisconnected = false;

    const requestEvents = async () => {
      if (!incidentId) return;
      const params = new URLSearchParams({ since: lastEventAt });
      const response = await apiRequest<EventResponse>({
        method: "GET",
        url: `/api/incidents/${encodeURIComponent(incidentId)}/events?${params}`,
        skipAuth: Boolean(incidentToken),
        headers: incidentToken
          ? { "x-incident-token": incidentToken }
          : undefined,
      });
      const events = response.events ?? [];
      if (events.length > 0) {
        onMissedEventsRef.current?.(events);
        const newest = events.reduce((latest, event) => {
          const date = event.created_at ?? event.at;
          return date && date > latest ? date : latest;
        }, lastEventAt);
        lastEventAt = newest;
      }
    };

    const handleAnyEvent = (event: string, ...args: unknown[]) => {
      const payload = args[0];
      onEventRef.current?.(event, payload);
      if (payload && typeof payload === "object") {
        const entry = payload as SocketEvent;
        const eventTime = entry.created_at ?? entry.at;
        if (eventTime && eventTime > lastEventAt) lastEventAt = eventTime;
      }
    };

    const handleConnect = () => {
      const shouldRecover = wasDisconnected;
      wasDisconnected = false;
      retryIndex = 0;
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      fallbackTimer = undefined;
      pollTimer = undefined;
      setConnection("online");

      if (incidentId) {
        socket.emit("join-incident", {
          incidentId,
          token: incidentToken,
        });
        if (shouldRecover) {
          void requestEvents().catch((error: unknown) => {
            console.error("Missed incident events could not be loaded:", error);
          });
        }
      }
    };

    const handleDisconnect = () => {
      if (!wasDisconnected) {
        wasDisconnected = true;
        setConnection(navigator.onLine ? "reconnecting" : "offline");
        fallbackTimer = window.setTimeout(() => {
          if (!incidentId) return;
          const poll = () => {
            void requestEvents().catch((error: unknown) => {
              console.error("Incident events could not be polled:", error);
            });
          };
          poll();
          pollTimer = window.setInterval(poll, POLL_INTERVAL_MS);
        }, POLL_AFTER_MS);
      }
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      const delay = RETRY_DELAYS[Math.min(retryIndex, RETRY_DELAYS.length - 1)];
      retryIndex += 1;
      reconnectTimer = window.setTimeout(() => {
        if (navigator.onLine) socket.connect();
      }, delay);
    };

    const handleOffline = () => setConnection("offline");
    const handleOnline = () => {
      setConnection("reconnecting");
      if (!socket.connected) socket.connect();
    };

    socket.auth = (callback) => {
      callback({ token: localStorage.getItem("quickreach_auth_token") || null });
    };
    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("connect_error", handleDisconnect);
    socket.onAny(handleAnyEvent);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    if (navigator.onLine) socket.connect();
    else setConnection("offline");

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("connect_error", handleDisconnect);
      socket.offAny(handleAnyEvent);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
      socket.disconnect();
    };
  }, [enabled, incidentId, incidentToken, setConnection]);
}
