import { useState, type FormEvent } from "react";
import { Checkbox, FormMessage, Input, Link, PasswordInput, SubmitButton } from "../ui/index.ts";
import { apiFetch, errorMessage, type SessionData } from "./api.ts";
import { AuthLayout } from "./AuthLayout.tsx";
import styles from "./auth.module.css";

export function LoginForm({ onSuccess }: { onSuccess: (data: SessionData) => void }) {
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identity, password, remember }),
      });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось войти."));
      onSuccess(await response.json() as SessionData);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось войти.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout title="Вход в панель">
    <p className={styles.text}>Введите почту или логин и пароль.</p>
    <form className={styles.form} onSubmit={submit}>
      <Input label="Почта или логин" value={identity} onChange={setIdentity}
        autoComplete="username" autoFocus required aria-invalid={error ? true : undefined} />
      <PasswordInput label="Пароль" value={password} onChange={setPassword}
        autoComplete="current-password" required aria-invalid={error ? true : undefined} />
      <Checkbox checked={remember} onChange={setRemember}>Запомнить меня</Checkbox>
      <FormMessage>{error}</FormMessage>
      <SubmitButton loading={busy}>Войти</SubmitButton>
    </form>
    <div className={styles.links}>
      <Link href="/register">Регистрация</Link>
      <Link href="/forgot-password">Забыли пароль?</Link>
    </div>
  </AuthLayout>;
}
