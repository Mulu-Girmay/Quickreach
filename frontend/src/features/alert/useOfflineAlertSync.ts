import { useEffect } from "react";
import { syncQueuedAlerts } from "./api";

export function useOfflineAlertSync(
  onSynced?: (count: number) => void,
): void {
  useEffect(() => {
    let active = true;
    const sync = () => {
      void syncQueuedAlerts()
        .then((count) => {
          if (active && count > 0) onSynced?.(count);
        })
        .catch((error: unknown) => {
          console.error("Queued alerts could not be synced:", error);
        });
    };

    if (navigator.onLine) sync();
    window.addEventListener("online", sync);
    return () => {
      active = false;
      window.removeEventListener("online", sync);
    };
  }, [onSynced]);
}
