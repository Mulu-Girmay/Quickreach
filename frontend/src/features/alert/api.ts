import { ApiError, apiRequest } from "../../lib/api/client";
import { useUiStore } from "../../app/uiStore";
import i18n from "../../lib/i18n";
import {
  enqueueAlert,
  getQueuedAlerts,
  removeQueuedAlert,
  type PublicAlertPayload,
} from "./offlineQueue";

const RETRY_DELAYS = [2000, 4000, 8000, 15000, 30000];
const ALERT_TIMEOUT_MS = 8000;
let queueSyncPromise: Promise<number> | null = null;

export interface PublicAlertResponse {
  incident?: Record<string, unknown>;
  incident_access_token?: string;
  queued?: boolean;
  client_request_id?: string;
  [key: string]: unknown;
}

export class AlertSubmissionError extends Error {
  constructor(
    message: string,
    public readonly failedAttempts: number,
    public readonly fallbackRecommended: boolean,
  ) {
    super(message);
    this.name = "AlertSubmissionError";
  }
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function ensureRequestId(payload: PublicAlertPayload): PublicAlertPayload {
  return {
    ...payload,
    source: payload.source || "web",
    client_request_id:
      payload.client_request_id ||
      (typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : createFallbackId()),
  };
}

function createFallbackId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function submitPublicAlert(
  input: PublicAlertPayload,
  onAttemptFailure?: (failedAttempts: number) => void,
): Promise<PublicAlertResponse> {
  const payload = ensureRequestId(input);
  if (!navigator.onLine) {
    const queued = await enqueueAlert(payload);
    useUiStore.getState().setConnection("queued");
    return { queued: true, client_request_id: queued.client_request_id };
  }

  useUiStore.getState().setConnection("sending");
  let lastError: Error = new Error(i18n.t("errors.alertFailed"));
  for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt += 1) {
    try {
      const response = await apiRequest<PublicAlertResponse>({
        method: "POST",
        url: "/api/incidents/public",
        data: payload,
        skipAuth: true,
        timeout: ALERT_TIMEOUT_MS,
      });
      useUiStore
        .getState()
        .setConnection(response.queued ? "queued" : "sent");
      return response;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      const failedAttempts = attempt + 1;
      onAttemptFailure?.(failedAttempts);

      if (!navigator.onLine) {
        const queued = await enqueueAlert(payload);
        useUiStore.getState().setConnection("queued");
        return { queued: true, client_request_id: queued.client_request_id };
      }
      if (error instanceof ApiError && !error.retryable) {
        useUiStore.getState().setConnection("online");
        throw error;
      }
      useUiStore.getState().setConnection("reconnecting");
      if (attempt === RETRY_DELAYS.length) break;
      await wait(RETRY_DELAYS[attempt]);
    }
  }

  throw new AlertSubmissionError(
    lastError.message,
    RETRY_DELAYS.length + 1,
    true,
  );
}

export function syncQueuedAlerts(): Promise<number> {
  if (queueSyncPromise) return queueSyncPromise;
  queueSyncPromise = syncQueue().finally(() => {
    queueSyncPromise = null;
  });
  return queueSyncPromise;
}

async function syncQueue(): Promise<number> {
  if (!navigator.onLine) return 0;
  const queuedAlerts = await getQueuedAlerts();
  if (queuedAlerts.length === 0) return 0;
  useUiStore.getState().setConnection("sending");
  let synced = 0;

  for (const queuedAlert of queuedAlerts) {
    try {
      const response = await apiRequest<PublicAlertResponse>({
        method: "POST",
        url: "/api/incidents/public",
        data: queuedAlert.payload,
        skipAuth: true,
        timeout: ALERT_TIMEOUT_MS,
      });
      await removeQueuedAlert(queuedAlert.client_request_id);
      window.dispatchEvent(new CustomEvent("quickreach-alert-synced", {
        detail: { client_request_id: queuedAlert.client_request_id, response },
      }));
      synced += 1;
    } catch (error) {
      useUiStore.getState().setConnection("queued");
      throw error;
    }
  }
  useUiStore.getState().setConnection("sent");
  return synced;
}
