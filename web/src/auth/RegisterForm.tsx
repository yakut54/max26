import { useState, type FormEvent } from "react";
import { EmailInput, FormMessage, Input, Link, PasswordInput, SubmitButton } from "../ui/index.ts";
import { apiFetch, errorMessage } from "./api.ts";
import { AuthLayout } from "./AuthLayout.tsx";
import { PasswordStrength } from "./PasswordStrength.tsx";
import styles from "./auth.module.css";

function defaultTimezone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Novosibirsk";
  return Intl.supportedValuesOf("timeZone").includes(zone) ? zone : "Asia/Novosibirsk";
}

export function RegisterForm() {
  const [email, setEmail] = useState("");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, login, password, timezone: defaultTimezone() }),
      });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось создать аккаунт."));
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось создать аккаунт.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout title="Регистрация">
    {sent
      ? <>
          <FormMessage tone="success">Проверьте почту. Мы отправили ссылку для подтверждения на 24 часа.</FormMessage>
          <div className={styles.links}><Link href="/login">Перейти ко входу</Link></div>
        </>
      : <>
          <p className={styles.text}>Создайте аккаунт. Пароль — от 8 до 128 символов.</p>
          <form className={styles.form} onSubmit={submit}>
            <EmailInput label="Почта" value={email} onChange={setEmail} autoFocus required />
            <Input label="Логин" value={login} onChange={setLogin} autoComplete="username"
              minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_.-]{2,31}" required
              hint="От 3 до 32 символов: латиница, цифры, точка, дефис и подчёркивание." />
            <PasswordInput label="Пароль" value={password} onChange={setPassword}
              autoComplete="new-password" minLength={8} maxLength={128} required />
            <PasswordStrength password={password} />
            <FormMessage>{error}</FormMessage>
            <SubmitButton loading={busy}>Создать аккаунт</SubmitButton>
          </form>
          <div className={styles.links}><Link href="/login">У меня уже есть аккаунт</Link></div>
        </>}
  </AuthLayout>;
}
