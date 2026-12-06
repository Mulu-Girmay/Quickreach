# Changelog

## Unreleased

- Added the Phase 0 backend safety tests and CI workflow.
- Restricted online volunteer data to privileged responders and removed reporter rankings from analytics.
- Added MongoDB, Redis, and incident SMS queue health details.
- Added 15-minute access tokens, rotating refresh tokens, and logout revocation.
- Added Redis-backed incident intake with idempotent retries and MongoDB replay sweeps.
- Replaced process-local incident timers with delayed escalation jobs and a 10-second MongoDB recovery sweeper.
- Added incident acknowledgement, location refinement, responder progress, decline and location updates, plus replayable event history.
- Added the volunteer offer and reassignment ladder, queued SMS retries with dead-letter alerts, early USSD incident creation, and a 5-minute service canary.
- Added rule-based triage, dispatcher overrides, 200 m / 5-minute duplicate merging, incident cancellation and enforced status progressions.
- Added reporter-only responder tracking with live location events and a Socket.IO Redis adapter for multi-instance broadcasts.
