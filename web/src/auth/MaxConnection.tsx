import { useEffect, useState } from "react";
import { Button, FormMessage } from "../ui/index.ts";
import { apiFetch } from "./api.ts";
import styles from "./ProfilePanel.module.css";

const messages = {
  missing: "Сохраните ссылку на свой аккаунт MAX.",
  denied: "Этот компьютер подключён к другому рабочему пространству.",
  waiting: "Откройте MAX на телефоне и отсканируйте QR-код.",
  mismatch: "В браузере открыт другой аккаунт MAX. Проверьте ссылку в профиле.",
  duplicate: "Этот аккаунт MAX уже подключён. Выберите другой аккаунт.",
  offline: "Браузер MAX недоступен. Обратитесь к администратору.",
  ready: "Аккаунт MAX подключён.",
  local: "Используется локальный браузер MAX.",
  checking: "Проверяем подключение к MAX…",
};

type Connection = { status: keyof typeof messages; qr?: string };

export function useMaxConnection(link: string | null) {
  const [connection, setConnection] = useState<Connection>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setConnection({ status: "checking" });
    async function check() {
      try {
        const response = await apiFetch("/api/max/connect", {
          method: "POST", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(40000)]),
        });
        if (!response.ok) throw Error("Connection failed");
        const result: Connection = await response.json();
        if (controller.signal.aborted) return;
        setConnection(result);
        if (result.status === "waiting") timer = setTimeout(check, 5000);
      } catch {
        if (!controller.signal.aborted) setConnection({ status: "offline" });
      }
    }
    void check();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [link, attempt]);
  return {
    ...connection,
    connected: connection.status === "ready" || connection.status === "local",
    retry: () => setAttempt(value => value + 1),
  };
}

export function MaxConnection({ connection }: { connection: ReturnType<typeof useMaxConnection> }) {
  const { status, qr, retry } = connection;
  return <>
    <FormMessage tone={connection.connected ? "success" : undefined}>{messages[status]}</FormMessage>
    {status === "waiting" && qr && <img className={styles.qr} width={256} height={256}
      alt="QR-код для входа в MAX" src={"data:image/png;base64," + qr} />}
    {["offline", "mismatch", "duplicate", "waiting"].includes(status) &&
      <Button type="button" onClick={retry}>Проверить подключение</Button>}
  </>;
}
