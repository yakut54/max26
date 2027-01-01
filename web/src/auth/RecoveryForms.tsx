import { useState, type FormEvent } from "react";
import { EmailInput, FormMessage, Link, PasswordInput, SubmitButton } from "../ui/index.ts";
import { apiFetch, errorMessage } from "./api.ts";
import { AuthLayout } from "./AuthLayout.tsx";
import { PasswordStrength } from "./PasswordStrength.tsx";
import styles from "./auth.module.css";

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось отправить письмо."));
      setSent(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить письмо.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout title="Восстановление пароля">
    {sent
      ? <FormMessage tone="success">Если адрес зарегистрирован, письмо отправлено. Ссылка действует 30 минут.</FormMessage>
      : <p className={styles.text}>Укажите почту аккаунта. Мы отправим ссылку для нового пароля.</p>}
    {!sent && <form className={styles.form} onSubmit={submit}>
      <EmailInput label="Почта" value={email} onChange={setEmail} autoFocus required />
      <FormMessage>{error}</FormMessage>
      <SubmitButton loading={busy}>Отправить ссылку</SubmitButton>
    </form>}
    <div className={styles.links}><Link href="/login">Вернуться ко входу</Link></div>
  </AuthLayout>;
}

export function ResetForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== repeat) {
      setError("Пароли не совпадают.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/auth/reset", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось изменить пароль."));
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось изменить пароль.");
    } finally {
      setBusy(false);
    }
  }

  return <AuthLayout title="Новый пароль">
    {done
      ? <FormMessage tone="success">Пароль изменён. Войдите с новым паролем.</FormMessage>
      : <>
          <p className={styles.text}>Придумайте пароль от 8 до 128 символов.</p>
          <form className={styles.form} onSubmit={submit}>
            <PasswordInput label="Новый пароль" value={password} onChange={setPassword}
              autoComplete="new-password" minLength={8} maxLength={128} autoFocus required />
            <PasswordStrength password={password} />
            <PasswordInput label="Повторите пароль" value={repeat} onChange={setRepeat}
              autoComplete="new-password" minLength={8} maxLength={128} required />
            <FormMessage>{error}</FormMessage>
            <SubmitButton loading={busy}>Сохранить пароль</SubmitButton>
          </form>
        </>}
    <div className={styles.links}><Link href="/login">Перейти ко входу</Link></div>
  </AuthLayout>;
}
