import { useEffect, useRef, useState } from "react";
import { FormMessage, Link } from "../ui/index.ts";
import { apiFetch, errorMessage } from "./api.ts";
import { AuthLayout } from "./AuthLayout.tsx";
import styles from "./auth.module.css";

export function ConfirmEmailPage({ token }: { token: string }) {
  const started = useRef(false);
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    apiFetch("/api/auth/confirm", { method: "POST", body: JSON.stringify({ token }) })
      .then(async (response) => {
        if (!response.ok) throw Error(await errorMessage(response, "Ссылка недействительна."));
        setState("done");
      })
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Ссылка недействительна.");
        setState("error");
      });
  }, [token]);

  return <AuthLayout title="Подтверждение почты">
    {state === "loading" && <p className={styles.text}>Проверяем ссылку…</p>}
    {state === "done" && <FormMessage tone="success">Почта подтверждена. Теперь можно войти.</FormMessage>}
    {state === "error" && <FormMessage>{error}</FormMessage>}
    <div className={styles.links}><Link href="/login">Перейти ко входу</Link></div>
  </AuthLayout>;
}
