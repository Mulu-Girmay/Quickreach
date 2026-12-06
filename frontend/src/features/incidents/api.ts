import { apiRequest } from "../../lib/api/client";
import type { PublicAlertResponse } from "../alert/api";
import type { PublicAlertPayload } from "../alert/offlineQueue";

export interface IncidentEvent {
  id?: string;
  type?: string;
  at?: string;
  created_at?: string;
  data?: Record<string, unknown>;
}

export interface IncidentRecord {
  _id?: string;
  id?: string;
  type?: string;
  status?: string;
  lat?: number | null;
  lng?: number | null;
  location_landmark?: string | null;
  reporter_phone?: string;
  description?: string;
  created_at?: string;
  updated_at?: string;
  acknowledged_at?: string | null;
  assigned_at?: string | null;
  en_route_at?: string | null;
  assigned_volunteer_name?: string | null;
  requires_verification?: boolean;
  citizen_cancel_requested_at?: string | null;
  [key: string]: unknown;
}

export interface IncidentMessage {
  _id?: string;
  id?: string;
  sender?: string;
  message: string;
  created_at?: string;
}

export interface IncidentResponder {
  name?: string | null;
  lat?: number | null;
  lng?: number | null;
  distance_km?: number | null;
  estimated_eta_minutes?: number | null;
  updated_at?: string | null;
}

export interface IncidentResponderResponse {
  status?: string;
  responder: IncidentResponder | null;
}

export interface IncidentEventsResponse {
  events: IncidentEvent[];
}

export const incidentsApi = {
  getById(incidentId: string, incidentToken: string) {
    return apiRequest<{ incident: IncidentRecord }>({
      method: "GET",
      url: `/api/incidents/${encodeURIComponent(incidentId)}`,
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
  createPublic(payload: PublicAlertPayload) {
    return apiRequest<PublicAlertResponse>({
      method: "POST",
      url: "/api/incidents/public",
      data: payload,
      skipAuth: true,
    });
  },
  acknowledge(incidentId: string) {
    return apiRequest({
      method: "POST",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/acknowledge`,
    });
  },
  handoff(incidentId: string, agencyId: string, reason?: string) {
    return apiRequest({
      method: "POST",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/handoff`,
      data: { agency_id: agencyId, reason },
    });
  },
  cancel(
    incidentId: string,
    incidentToken: string,
    reason: "cancelled" | "false_alarm" | "no_longer_needed",
  ) {
    return apiRequest<{ incident: IncidentRecord; review_requested?: boolean }>({
      method: "POST",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/cancel`,
      data: { reason },
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
  refineLocation(
    incidentId: string,
    incidentToken: string,
    location: {
      lat: number;
      lng: number;
      location_source: string;
      location_accuracy?: number;
    },
  ) {
    return apiRequest({
      method: "POST",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/location`,
      data: location,
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
  updateProgress(
    incidentId: string,
    progress: "en_route" | "on_scene" | "done" | "cannot_reach",
  ) {
    return apiRequest({
      method: "PATCH",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/progress`,
      data: { progress },
    });
  },
  declineVolunteerOffer(incidentId: string) {
    return apiRequest({
      method: "POST",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/volunteer-decline`,
    });
  },
  getEvents(
    incidentId: string,
    since: string,
    incidentToken?: string,
  ) {
    const query = new URLSearchParams({ since });
    return apiRequest<IncidentEventsResponse>({
      method: "GET",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/events?${query}`,
      skipAuth: Boolean(incidentToken),
      headers: incidentToken
        ? { "x-incident-token": incidentToken }
        : undefined,
    });
  },
  getResponder(incidentId: string, incidentToken: string) {
    return apiRequest<IncidentResponderResponse>({
      method: "GET",
      url: `/api/incidents/${encodeURIComponent(incidentId)}/responder`,
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
  getMessages(incidentId: string, incidentToken: string) {
    return apiRequest<{ messages: IncidentMessage[] }>({
      method: "GET",
      url: `/api/messages/${encodeURIComponent(incidentId)}`,
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
  sendMessage(
    incidentId: string,
    incidentToken: string,
    message: string,
  ) {
    return apiRequest<IncidentMessage>({
      method: "POST",
      url: "/api/messages",
      data: { incident_id: incidentId, sender: "citizen", message },
      skipAuth: true,
      headers: { "x-incident-token": incidentToken },
    });
  },
};
