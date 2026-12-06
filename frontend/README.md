# QuickReach frontend

QuickReach is an English-first emergency alert and dispatch web app for the
Addis Ababa portfolio demo. The frontend uses React, Vite, Tailwind CSS 4,
React Router, TanStack Query, Leaflet, and Socket.IO.

## Run locally

```sh
npm install
npm run dev
```

Vite proxies `/api` requests to `http://localhost:3000`. To use the mock API
instead of the backend, run `VITE_ENABLE_MOCKS=true npm run dev`. Mock agencies,
facilities, incidents, and authentication are demo data only.

## Public alert screen

The public Home/Alert experience is available at `/` and `/panic`. It is
responsive for mobile and desktop, supports a hold-to-send alert, location
fallback, the five-second cancellation window, and optional post-alert triage
details. Successful alerts include a private `/track/:incidentId?token=...`
link for live status, responder location, and dispatch chat. Tracking uses
token-authenticated API requests and the incident socket room; its schematic
map does not send incident coordinates to an external tile provider. Shared
components live in `src/design/ui.tsx`; public, account, volunteer, and staff
shells live in `src/design/shells.tsx`.

Tailwind 4 uses the CSS-first `@theme` configuration in
`src/design/tokens.css`; a legacy `tailwind.config` is intentionally not used.
The theme uses a system font stack and honors reduced-motion preferences.
English UI strings are in `src/locales/en.json` and initialized by
`src/lib/i18n.ts`.

## Frontend foundations

- `src/lib/api/client.ts` is the Axios client. It refreshes access tokens once
  after a 401 and the existing `src/lib/api.js` wrapper preserves compatibility
  with current pages.
- Typed domain endpoints are under `src/features/*/api.ts`.
- `src/lib/socket/useSocket.ts` owns reconnect backoff, incident-room joins,
  missed-event recovery, and polling fallback.
- Public alert payloads can be stored in IndexedDB and synced by
  `src/features/alert/useOfflineAlertSync.ts`.
- MSW handlers are in `src/mocks/handlers.ts`. Enable browser mocks with
  `VITE_ENABLE_MOCKS=true`; tests use the same handlers.
- `vite-plugin-pwa` builds the service worker and install manifest.

## Checks

```sh
npm run typecheck
npm test
npm run lint
npm run build
```

The existing JavaScript pages are being migrated incrementally; new frontend
foundation and domain modules use TypeScript.
