import { useCallback, useEffect, useState } from "react";
import type { Action } from "./control.ts";
import type { FeedEvent, Report } from "./report.ts";

export type Feed = {
  connected: boolean;
  lost: boolean;
  online: boolean;
  report: Report | null;
  lastRead: number;
};

// Live report stream: the server pushes the whole snapshot on every change.
export function useReport(): Feed {
  const [feed, setFeed] = useState<Feed>({
    connected: false,
    lost: false,
    online: false,
    report: null,
    lastRead: 0,
  });
  useEffect(() => {
    const stream = new EventSource("/events");
    stream.onopen = () =>
      setFeed((prev) => ({ ...prev, connected: true, lost: false }));
    stream.onerror = () => setFeed((prev) => ({ ...prev, lost: true }));
    stream.onmessage = (event) => {
      const { online, latest, lastRead } = JSON.parse(event.data) as FeedEvent;
      setFeed({
        connected: true,
        lost: false,
        online,
        report: latest,
        lastRead,
      });
    };
    return () => stream.close();
  }, []);
  return feed;
}

export function useControl(data: Report | null, campaign: number | "all" = 1) {
  const [requested, setRequested] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const resumed = data?.pause === false && data.workerOnline !== false && data.pausedAt == null;
  useEffect(() => {
    if (requested === "pause" ? data?.pause === true : requested === "resume" && resumed) {
      setRequested(null);
      setError(null);
    }
  }, [data, requested, resumed]);
  useEffect(() => {
    if (requested !== "resume") return;
    const timer = setTimeout(() => {
      setRequested(null);
      setError("Планировщик не подтвердил запуск. Проверьте состояние MAX.");
    }, 15000);
    return () => clearTimeout(timer);
  }, [requested]);
  const run = useCallback(
    async (action: Action) => {
      setRequested(action);
      setError(null);
      try {
        const response = await fetch(
          "/" + action + (campaign === 1 ? "" : "/" + campaign),
          {
            method: "POST",
            headers: { "X-Max26-Control": "1" },
            signal: AbortSignal.timeout(12000),
          },
        );
        if (!response.ok) throw Error("Rejected");
      } catch {
        setRequested(null);
        setError("Команда не подтверждена. Проверьте состояние планировщика.");
      }
    },
    [campaign],
  );
  return { requested, error, run };
}
