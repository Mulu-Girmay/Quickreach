# QuickReach — Emergency Response & Dispatch Platform

QuickReach is a full-stack emergency incident reporting, triage, and multi-agency dispatch platform designed for low-connectivity environments. Citizens can trigger emergency alerts from an installable Progressive Web App (PWA) with offline queuing or via a USSD menu (`*888#` flow) for feature phones, while agencies coordinate responders, facilities, and escalations in real time.

---

## Table of Contents

- [Architecture](#-architecture)
- [Core Capabilities](#-core-capabilities)
- [Tech Stack](#-tech-stack)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Authentication & Security](#-authentication--security)
- [API Overview](#-api-overview)
- [Real-Time Events (Socket.IO)](#-real-time-events-socketio)
- [Database Models](#-database-models)
- [PWA & Offline Support](#-pwa--offline-support)
- [Testing & CI](#-testing--ci)
- [Known Limitations](#-known-limitations)
- [License](#-license)

---

## 🏗 Architecture

```text
┌──────────────────────────────────────────────────────────────────────────┐
│                           QUICKREACH PLATFORM                            │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│   Citizen PWA (React + Vite)         Operations Web (React + Vite)       │
│   • Hold-to-send SOS & tracking      • Super Admin Console               │
│   • IndexedDB offline alert queue    • Dispatcher Queue & Map            │
│   • Dynamic MongoDB coverage areas   • Volunteer Mode & History          │
│   • First-Aid guide (EN / አማርኛ)      • Web Push + Live Chat + Video SOS  │
│                 │                                   │                    │
│                 └─────────────────┬─────────────────┘                    │
│                                   │ HTTPS / WSS                          │
│                                   │ (httpOnly JWT cookies + X-CSRF-Token)│
│                         ┌─────────▼──────────┐                           │
│                         │  Express 5 API     │                           │
│                         │  + Socket.IO       │◄──── POST /ussd (USSD)    │
│                         └─────────┬──────────┘                           │
│                                   │                                      │
│         ┌─────────────────────────┼─────────────────────────┐            │
│         ▼                         ▼                         ▼            │
│   ┌───────────┐           ┌───────────────┐         ┌──────────────┐     │
│   │  MongoDB  │           │ Redis + BullMQ│         │ Integrations │     │
│   │ (Mongoose)│           │ (Optional in  │         │ • Web Push   │     │
│   │           │           │  local dev;   │         │ • SMTP Email │     │
│   │           │           │  queues/socket│         │ • Jitsi Meet │     │
│   └───────────┘           │  adapter/USSD)│         └──────────────┘     │
│                           └───────────────┘                              │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## ✨ Core Capabilities

### Citizens (No Account Required for SOS)
- **One-hold Emergency Alert (`HomeAlertPage`)**: Captures GPS coordinates, falls back to last-known location or active agency coverage areas loaded from `/api/agencies/public-areas`, and queues alerts in IndexedDB when offline (`useOfflineAlertSync`).
- **5-Second Accidental Cancellation Window**: Immediate self-cancel or post-window false-alarm review request.
- **Live Incident Tracking (`/track/:incidentId`)**: Token-scoped timeline, responder map, ETA, quick replies, live chat, and Jitsi video link sharing.
- **USSD Reporting (`POST /ussd`)**: Multi-step feature-phone menu supporting Medical, Fire, and Police selection across configured locations.
- **Multilingual First-Aid Guide (`/first-aid`)**: English and Amharic (`አማርኛ`) guidance for bleeding, CPR, and breathing emergencies, plus configured official emergency numbers.

### Volunteers
- **Agency-Scoped Onboarding**: Apply to an active `health` or `fire` agency with email verification and dispatcher approval before going online.
- **Availability & GPS Sync (`VolunteerMode`)**: Toggle online/offline status, stream GPS updates, discover nearby unassigned incidents, and run the 3-point safety checklist (`ppe`, `scene_safe`, `communication`) before marking `En route`.
- **Race-Safe Acceptance & Help Requests**: Atomic conditional acceptance (`volunteer-accept`) guarantees only one responder claims an incident, with a panic/help button (`POST /api/volunteers/me/help`) alerting agency dispatchers.

### Dispatchers
- **Agency-Scoped Operations (`/dashboard`, `/incidents`)**: Real-time Socket.IO queue sorted by severity, live responder/facility map, nearest-facility recommendation, timeline audit trail, live chat, video SOS, and outcome/note resolution modal.
- **Volunteer & Facility Management (`/volunteers`, `/hospitals`, `/analytics`)**: Approve/reject verified volunteers, manage facility bed capacity (with 12-hour staleness indicators), and inspect agency response metrics.

### Super Admins (`/admin/*`)
- **Agencies**: Register, edit, verify, suspend (with reason), activate, and delete agencies with sub-city/radius/polygon coverage.
- **Staff Accounts**: Invite dispatchers via email (no default passwords), resend invitations, edit agency assignments, activate/deactivate, and delete accounts via confirmation modals with required audit reasons.
- **Abuse & Trust Review**: Monitor velocity-flagged reporters, callback verification flags, and strike counts; lift or apply restrictions with full audit logging.
- **Audit Log & Global Settings**: Searchable audit log with CSV export and configurable escalation timers, volunteer radii, abuse thresholds, and official emergency numbers.

---

## 🛠 Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Node.js, Express 5, Mongoose 8 (MongoDB), Socket.IO 4, BullMQ 5, `jsonwebtoken`, `bcryptjs`, `express-rate-limit`, `nodemailer`, `web-push` |
| **Frontend** | React 19, Vite 6, TypeScript + JSX, Tailwind CSS 4, Zustand 5, TanStack React Query 5, React Router 7, Axios, React Hook Form + Zod, i18next, Leaflet / React-Leaflet, `idb`, `vite-plugin-pwa` (Workbox) |
| **Testing & Tooling** | Backend: Jest 30, Supertest, `mongodb-memory-server`, ESLint · Frontend: Vitest 3, Testing Library, MSW 2, TypeScript (`tsc --noEmit`), ESLint |

---

## 📁 Project Structure

```text
Quickreach/
├── .github/workflows/ci.yml      # GitHub Actions verification pipeline
├── backend/
│   ├── .env.example              # Backend environment template
│   ├── src/
│   │   ├── app.js                # Express app + CORS + CSRF + route mounting
│   │   ├── index.js              # Server boot, DB/Redis init, workers, sweeper
│   │   ├── config/               # Env, CORS policy, defaults, messages
│   │   ├── lib/                  # Auth/cookies/CSRF, MongoDB, Redis, push, SMS
│   │   ├── middleware/           # Role guards, rate limiters, incident-token access
│   │   ├── models/               # Mongoose schemas (User, Incident, AuditLog, etc.)
│   │   ├── modules/              # abuse, accounts, agencies, escalation, incidents
│   │   ├── queues/               # BullMQ queue definitions
│   │   ├── routes/               # analytics, hospitals, messages, push, stats, system, volunteers
│   │   ├── scripts/              # seedDemo.js, createPrivilegedUser.js, migrateRoles.js, checkPaths.js
│   │   ├── services/             # canary, hospitalRecommendation, incidentNotifier, incidentTimeline, publicStats, pushFanout
│   │   ├── sockets/              # Socket.IO server, rooms, Redis adapter
│   │   ├── ussd/                 # USSD menu state machine
│   │   └── workers/              # emailWorker, escalationWorker, incidentIntakeWorker, incidentSmsWorker
│   └── tests/                    # safety-net + phase1..4 + Redis refresh tests
└── frontend/
    ├── index.html                # App shell & PWA meta tags
    ├── vite.config.js            # Vite + Vitest + VitePWA (injectManifest) config
    ├── public/                   # PWA icons (SVG + 192/512/maskable/apple-touch PNGs)
    └── src/
        ├── app/                  # ErrorBoundary, RoleGuard, authStore, uiStore
        ├── components/           # AuthProvider, WorkspaceLayout, AppSidebar, EmergencyChat, NotificationSystem, PwaInstallPrompt, etc.
        ├── design/               # Reusable UI primitives, shells, privacy/terms pages
        ├── features/             # Typed API modules & offline alert queue (idb)
        ├── lib/                  # Axios client, Socket.IO client, i18n
        ├── locales/              # en.json translations
        ├── mocks/                # MSW fixtures & handlers (dev/tests only)
        ├── pages/                # Citizen, Volunteer, Dispatcher, SuperAdmin, Auth pages
        └── service-worker.js     # Workbox precaching, runtime caching, push notifications
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** >= 22 (recommended; CI runs Node 22)
- **MongoDB** >= 6.0
- **Redis** >= 6.2 (optional locally when `ENABLE_REDIS=false`; required in multi-instance production)

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
# Edit backend/.env with your MONGO_URI and a 32+ char JWT_SECRET & ABUSE_HASH_SECRET
```

Seed demo agencies, facilities, settings, and the development super admin account (`super@gmail.com` / `super123`, disabled when `NODE_ENV=production`):

```bash
npm run seed
npm run dev
```

Or create a privileged user explicitly:

```bash
npm run create-user
```

### 2. Frontend Setup

```bash
cd frontend
npm install
```

Create `frontend/.env` if your backend is not on the Vite proxy default (`http://localhost:3000`):

```env
VITE_API_URL=http://localhost:3000
```

Run in development or preview the production PWA build:

```bash
npm run dev       # http://localhost:5173
# or test the built PWA + service worker:
npm run build && npm run preview
```

---

## ⚙️ Environment Variables

### Backend (`backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `MONGO_URI` (or `MONGODB_URI`) | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Signing secret for access/refresh JWTs (server exits if missing) |
| `ABUSE_HASH_SECRET` | Recommended | Distinct secret for hashing phone/device identities |
| `PORT` | No | Server port (default `3000`) |
| `NODE_ENV` | No | `development`, `test`, or `production` |
| `APP_BASE_URL` | No | Frontend base URL for email links (default `http://localhost:5173`) |
| `CORS_ORIGINS` | No | Comma-separated allowed production frontend origins |
| `ENABLE_REDIS` / `REDIS_URL` | No | Set `ENABLE_REDIS=false` locally without Redis; provide `REDIS_URL` in production |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | For email | SMTP settings for verification, password reset, and dispatcher invites |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CONTACT_EMAIL` | For Web Push | Keys for `web-push` dispatcher/volunteer notifications |

### Frontend (`frontend/.env`)

| Variable | Description |
|---|---|
| `VITE_API_URL` (or `VITE_API_BASE_URL`) | Backend base URL for Axios and Socket.IO (uses relative paths / Vite `/api` proxy if omitted) |
| `VITE_ENABLE_MOCKS` | Set `"true"` in dev mode to activate MSW mock handlers |

---

## 🔐 Authentication & Security

- **Browser Sessions via `httpOnly` Cookies:** `/api/auth/login`, `/api/auth/register`, and `/api/auth/refresh` issue `httpOnly` `quickreach_access_token` (15m default) and `quickreach_refresh_token` (single-use rotated in Redis or local fallback) cookies. The frontend sends requests with `withCredentials: true` and does **not** store JWTs in `localStorage`.
- **CSRF Protection:** Auth responses issue a `quickreach_csrf_token` cookie; state-changing cookie-authenticated requests (`POST`, `PUT`, `PATCH`, `DELETE`) must supply a matching `X-CSRF-Token` header verified with `crypto.timingSafeEqual`. Non-browser API clients may still authenticate using `Authorization: Bearer <token>`.
- **Role & Agency Scoping:** Middleware (`authMiddleware`, `requireRoles`) enforces `citizen`, `volunteer`, `dispatcher`, and `super_admin` permissions, and agency-scoped endpoints isolate data per agency.
- **Abuse Controls:** Rate limiting (`express-rate-limit`), velocity tracking, callback/phone verification flags, and 90-day decaying false-alarm strikes with super-admin review.

---

## 📡 API Overview

### Auth & Accounts (`/api/auth`)
- `POST /api/auth/register` — Register citizen or volunteer account
- `POST /api/auth/login` — Authenticate and set `httpOnly` + CSRF cookies
- `POST /api/auth/refresh` — Rotate refresh token (cookie or body)
- `POST /api/auth/logout` — Revoke refresh token and clear cookies
- `GET /api/auth/me` — Current authenticated user profile
- `PATCH /api/auth/change-password`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`
- `POST /api/auth/verify-email`, `POST /api/auth/resend-verification`
- `GET /api/auth/invite-preview`, `POST /api/auth/activate`
- `POST /api/auth/send-phone-verification`, `POST /api/auth/verify-phone`
- `GET /api/auth/dispatchers` (`super_admin`)

### Agencies & Super Admin (`/api/agencies`, `/api/admin`)
- `GET /api/agencies/public-options` — Active health/fire agencies for volunteer registration
- `GET /api/agencies/public-areas` — Active agency coverage sub-cities and centers for citizen SOS fallback
- `GET / POST /api/agencies`, `PATCH / DELETE /api/agencies/:agencyId`
- `GET / POST /api/agencies/:agencyId/facilities`, `PATCH /api/agencies/facilities/:facilityId`
- `POST /api/admin/dispatchers`, `POST /api/admin/dispatchers/:userId/resend-invite`, `PATCH /api/admin/dispatchers/:userId/status`, `PATCH / DELETE /api/admin/dispatchers/:userId`
- `GET /api/admin/restrictions`, `PATCH /api/admin/restrictions/:userId`, `GET /api/admin/review`, `PATCH /api/admin/review/:identityId`
- `GET /api/admin/audit`, `GET / PATCH /api/admin/settings`

### Incidents, Volunteers, Facilities, Messaging & System
- `POST /api/incidents/public` — Idempotent public SOS creation (returns `incident_access_token`)
- `GET /api/incidents`, `GET /api/incidents/:id`, `GET /api/incidents/:id/events`, `GET /api/incidents/:id/responder`
- `POST /api/incidents/:id/location`, `POST /api/incidents/:id/cancel`
- `POST /api/incidents/:id/acknowledge`, `PATCH /api/incidents/:id/triage`, `PATCH /api/incidents/:id/status`, `POST /api/incidents/:id/handoff`, `POST /api/incidents/:id/verify-reporter`
- `POST /api/incidents/:id/volunteer-accept`, `POST /api/incidents/:id/volunteer-decline`, `PATCH /api/incidents/:id/progress`, `POST /api/incidents/:id/responder-location`
- `GET /api/incidents/:id/recommendation`, `GET /api/incidents/:id/timeline`
- `GET /api/volunteers`, `GET /api/volunteers/online`, `GET /api/volunteers/pending`, `PATCH /api/volunteers/:id/approval`, `GET /api/volunteers/me`, `GET /api/volunteers/me/history`, `PATCH /api/volunteers/me/status`, `POST /api/volunteers/me/help`, `GET /api/volunteers/help-requests`, `PATCH /api/volunteers/help-requests/:id`
- `GET /api/messages/:incidentId`, `POST /api/messages`
- `GET /api/push/vapid-public-key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe`
- `GET /api/analytics/overview`, `GET /api/stats/public`, `GET /api/settings/public`, `GET /health`, `POST /ussd`

---

## ⚡ Real-Time Events (Socket.IO)

Connections authenticate via `httpOnly` cookie (`quickreach_access_token`) or `socket.handshake.auth.token` and auto-join role-scoped rooms (`agency:{agencyId}`, `volunteer:{userId}`, or `team:super-admin`). Citizens and responders join `incident:{incidentId}` via `join-incident` (verified by `incident_access_token` or assignment/agency).

Key events: `new-incident`, `incident-updated`, `incident-acknowledged`, `incident-false-alarm-requested`, `responder-location`, `volunteer-updated`, `volunteer-help-requested`, `volunteer-message`, and `message-{incidentId}`.

---

## 🗄 Database Models

- **`User`** (`users` collection) — `name`, `email`, `password` (bcrypt), `role` (`citizen`, `volunteer`, `dispatcher`, `super_admin`), `agency_id`, `skills`, `approved_skills`, `approval_status`, `status`, `email_verified`, `is_online`, `lat`/`lng`, `push_subscriptions`.
- **`Agency`** — `name`, `type` (`health`, `fire`, `police`, `other`), `coverage` (`center`, `radius_km`, `sub_cities`, `polygon`), `status`, `is_call_taker`.
- **`Facility`** (and legacy `Hospital`) — `agency_id`, `name`, `lat`/`lng`, `capacity`, `available_beds`, `capacity_updated_at`.
- **`Incident`** & **`IncidentEvent`** — Incident lifecycle, `client_request_id` idempotency, triage score/override, responder assignment, escalation deadlines, and append-only timeline events.
- **`Message`**, **`VolunteerHelpRequest`**, **`AbuseIdentity`**, **`AuditLog`**, **`Settings`**.

---

## 📱 PWA & Offline Support

- Configured via `vite-plugin-pwa` (`strategies: "injectManifest"`) in [frontend/vite.config.js](file:///home/mulu/Personal%20Project/Quickreach/frontend/vite.config.js) with [frontend/src/service-worker.js](file:///home/mulu/Personal%20Project/Quickreach/frontend/src/service-worker.js).
- Includes PNG (`192x192`, `512x512`, `maskable`, `apple-touch-icon`) and SVG icons, `NetworkFirst` caching for public non-PII configuration endpoints, IndexedDB offline SOS queuing (`frontend/src/features/alert/offlineQueue.ts`), Web Push handling, and an install prompt (`PwaInstallPrompt`).

---

## 🧪 Testing & CI

CI runs on every push and pull request (`.github/workflows/ci.yml`):

```bash
# Backend checks
npm run lint --prefix backend
npm run check:paths --prefix backend
npm test --prefix backend

# Frontend checks
npm run typecheck --prefix frontend
npm run lint --prefix frontend
npm test --prefix frontend
npm run build --prefix frontend
```

---

## ⚠️ Known Limitations

- Responder ETA uses straight-line haversine estimation rather than road-network turn-by-turn routing.
- Chat relies on HTTPS/WSS transport encryption without end-to-end key exchange.
- `IVRSimulator` is a UI simulator for call-flow demonstration rather than a live telephony integration.
- Production deployments must provide valid `SMTP_*`, `VAPID_*`, `REDIS_URL`, and regional emergency fallback numbers (`official_numbers`, `sms_fallback_number`).

---

## 📄 License

MIT
