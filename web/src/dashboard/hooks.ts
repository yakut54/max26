import { useCallback, useEffect, useState } from "react";
import { deriveControl, type Action } from "./control.ts";
import type { FeedEvent, Report } from "./report.ts";
import { useToast } from "../ui/Toast.tsx";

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
  const notify = useToast();
  const resumed = data?.pause === false && data.workerOnline !== false && !data.workerFailure && data.pausedAt == null;
  useEffect(() => {
    if (requested === "pause" ? data?.pause === true : requested === "resume" && resumed) {
      setRequested(null);
      const name = campaign === "all" ? "Все публикации" : "Рассылка " + campaign;
      notify(name + (requested === "pause" ? " · На паузе" : " · Возобновлено"));
    }
  }, [data, requested, resumed, campaign, notify]);
  useEffect(() => {
    if (requested !== "resume") return;
    const timer = setTimeout(() => {
      setRequested(null);
      notify("Планировщик не подтвердил запуск. Проверьте состояние MAX.", "danger");
    }, 15000);
    return () => clearTimeout(timer);
  }, [requested, notify]);
  const run = useCallback(
    async (action: Action) => {
      setRequested(action);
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
        notify("Команда не подтверждена. Проверьте состояние планировщика.", "danger");
      }
    },
    [campaign, notify],
  );
  return { requested, run };
}

export function useMailingControl(report:Report, id:number, online:boolean, now:number) {
  const queue = report.queues?.[id] ?? (id===2 ? report.dual?.second : report);
  const data = online && (id!==2 || report.dual) ? {
    ...report,
    pausedAt:queue?.pausedAt,
    pause:report.pauses?.[id] ?? (id===2 ? report.pauseSecond : report.pause),
  } : null;
  const control = useControl(data,id);
  const view = deriveControl(data,control.requested,now);
  return { data, view, run:control.run };
}
