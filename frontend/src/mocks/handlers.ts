import { http, HttpResponse } from "msw";
import { demoAgencies, demoFacilities } from "./fixtures";

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const demoIncident = () => ({
  _id: "demo-incident-4821",
  id: "demo-incident-4821",
  type: "Medical",
  status: "En route",
  triage_score: 3,
  lat: 8.99,
  lng: 38.79,
  location_landmark: "Bole Sub-City",
  created_at: minutesAgo(6),
  acknowledged_at: minutesAgo(5),
  assigned_at: minutesAgo(4),
  en_route_at: minutesAgo(3),
  assigned_volunteer_name: "Abebe T.",
});

const demoTrackingMessages = () => [
  {
    _id: "demo-message-1",
    sender: "volunteer",
    message: "Abebe T.: I am 6 minutes away near Bole Medhanialem. Stay where you are.",
    created_at: minutesAgo(1),
  },
];

export const handlers = [
  http.get("*/api/health", () =>
    HttpResponse.json({ status: "ok", mode: "demo" }),
  ),
  http.get("*/api/agencies", () =>
    HttpResponse.json({ agencies: demoAgencies }),
  ),
  http.get("*/api/agencies/public-areas", () =>
    HttpResponse.json({
      areas: [
        { value: "Bole", lat: 8.99, lng: 38.79 },
        { value: "Kirkos", lat: 9.01, lng: 38.76 },
      ],
      agencies: demoAgencies,
    }),
  ),
  http.get("*/api/agencies/:agencyId/facilities", ({ params }) =>
    HttpResponse.json({
      facilities: demoFacilities.filter(
        (facility) => facility.agency_id === params.agencyId,
      ),
    }),
  ),
  http.post("*/api/agencies/:agencyId/facilities", async ({ params, request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json(
      {
        facility: {
          ...body,
          _id: `demo-facility-${Date.now()}`,
          agency_id: params.agencyId,
          capacity_updated_at: new Date().toISOString(),
        },
      },
      { status: 201 },
    );
  }),
  http.patch("*/api/agencies/facilities/:facilityId", async ({ params, request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({
      facility: {
        ...body,
        _id: params.facilityId,
        capacity_updated_at: new Date().toISOString(),
      },
    });
  }),
  http.get("*/api/hospitals", () =>
    HttpResponse.json({ hospitals: demoFacilities }),
  ),
  http.post("*/api/hospitals", async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json(
      { hospital: { ...body, _id: `demo-hospital-${Date.now()}` } },
      { status: 201 },
    );
  }),
  http.patch("*/api/hospitals/:hospitalId", async ({ params, request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    return HttpResponse.json({
      hospital: { ...body, _id: params.hospitalId },
    });
  }),
  http.post("*/api/incidents/public", async ({ request }) => {
    const body = (await request.json()) as {
      client_request_id?: string;
      type?: string;
    };
    return HttpResponse.json(
      {
        client_request_id: body.client_request_id,
        incident_access_token: "demo-incident-access-token",
        incident: {
          _id: "demo-incident-4821",
          id: "demo-incident-4821",
          type: body.type || "Medical",
          status: "Pending",
          triage_score: 3,
        },
      },
      { status: 201 },
    );
  }),
  http.get("*/api/incidents/:incidentId", () =>
    HttpResponse.json({ incident: demoIncident() }),
  ),
  http.get("*/api/incidents/:incidentId/events", () =>
    HttpResponse.json({
      events: [
        { type: "incident.created", at: minutesAgo(6) },
        { type: "incident.acknowledged", at: minutesAgo(5) },
        { type: "incident.accepted", at: minutesAgo(4) },
        { type: "volunteer.en_route", at: minutesAgo(3) },
      ],
    }),
  ),
  http.get("*/api/incidents/:incidentId/responder", () =>
    HttpResponse.json({
      status: "En route",
      responder: {
        name: "Abebe T.",
        lat: 8.998,
        lng: 38.796,
        distance_km: 1.2,
        estimated_eta_minutes: 6,
        updated_at: minutesAgo(1),
      },
    }),
  ),
  http.get("*/api/messages/:incidentId", () =>
    HttpResponse.json({ messages: demoTrackingMessages() }),
  ),
  http.post("*/api/incidents/:incidentId/cancel", () =>
    HttpResponse.json({
      incident: { ...demoIncident(), status: "Cancelled" },
    }),
  ),
  http.post("*/api/incidents/:incidentId/location", () =>
    HttpResponse.json({ incident: { location_source: "gps_refined" } }),
  ),
  http.post("*/api/messages", async ({ request }) => {
    const body = (await request.json()) as {
      sender?: string;
      message?: string;
    };
    return HttpResponse.json(
      {
        ...body,
        _id: `demo-message-${Date.now()}`,
        created_at: new Date().toISOString(),
      },
      { status: 201 },
    );
  }),
  http.post("*/api/auth/login", () =>
    HttpResponse.json({
      user: {
        id: "demo-dispatcher",
        name: "Demo Dispatcher",
        role: "dispatcher",
        agency_id: "demo-health",
      },
    }),
  ),
  http.post("*/api/auth/register", () =>
    HttpResponse.json(
      {
        user: { id: "demo-citizen", name: "Demo Citizen", role: "citizen" },
      },
      { status: 201 },
    ),
  ),
  http.get("*/api/auth/me", () =>
    HttpResponse.json({
      user: {
        id: "demo-dispatcher",
        name: "Demo Dispatcher",
        role: "dispatcher",
        agency_id: "demo-health",
      },
    }),
  ),
  http.post("*/api/auth/refresh", () => HttpResponse.json({ refreshed: true })),
  http.post("*/api/auth/logout", () => HttpResponse.json({ success: true })),
];
