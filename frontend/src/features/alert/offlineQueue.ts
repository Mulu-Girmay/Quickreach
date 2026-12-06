import { openDB, type DBSchema } from "idb";

export interface PublicAlertPayload {
  type: string;
  lat: number;
  lng: number;
  reporter_phone: string;
  description?: string;
  source?: string;
  location_source?: string;
  location_accuracy?: number;
  location_landmark?: string;
  triage_answers?: Record<string, string | boolean>;
  client_request_id?: string;
}

export interface QueuedAlert {
  client_request_id: string;
  payload: PublicAlertPayload & {
    client_request_id: string;
    offline_created: true;
    client_created_at: string;
  };
  created_at: string;
}

interface QuickReachOfflineDB extends DBSchema {
  alerts: {
    key: string;
    value: QueuedAlert;
    indexes: { "created-at": string };
  };
}

const DATABASE_NAME = "quickreach-offline";
const DATABASE_VERSION = 1;

let database: ReturnType<typeof openDB<QuickReachOfflineDB>> | undefined;

function getDatabase() {
  if (!database) {
    database = openDB<QuickReachOfflineDB>(
      DATABASE_NAME,
      DATABASE_VERSION,
      {
        upgrade(db) {
          if (!db.objectStoreNames.contains("alerts")) {
            const store = db.createObjectStore("alerts", {
              keyPath: "client_request_id",
            });
            store.createIndex("created-at", "created_at");
          }
        },
      },
    );
  }
  return database;
}

function createRequestId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function enqueueAlert(
  payload: PublicAlertPayload,
): Promise<QueuedAlert> {
  const createdAt = new Date().toISOString();
  const requestId = payload.client_request_id || createRequestId();
  const queuedAlert: QueuedAlert = {
    client_request_id: requestId,
    created_at: createdAt,
    payload: {
      ...payload,
      source: payload.source || "web",
      client_request_id: requestId,
      client_created_at: createdAt,
      offline_created: true,
    },
  };
  await (await getDatabase()).put("alerts", queuedAlert);
  return queuedAlert;
}

export async function getQueuedAlerts(): Promise<QueuedAlert[]> {
  return (await getDatabase()).getAllFromIndex("alerts", "created-at");
}

export async function removeQueuedAlert(clientRequestId: string): Promise<void> {
  await (await getDatabase()).delete("alerts", clientRequestId);
}

export async function updateQueuedAlert(
  clientRequestId: string,
  changes: Partial<PublicAlertPayload>,
): Promise<void> {
  const db = await getDatabase();
  const queuedAlert = await db.get("alerts", clientRequestId);
  if (!queuedAlert) {
    throw new Error("Queued alert was not found.");
  }
  await db.put("alerts", {
    ...queuedAlert,
    payload: { ...queuedAlert.payload, ...changes },
  });
}
