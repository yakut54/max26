import { useMemo, useState, type FormEvent } from "react";
import { Avatar, Button, FilePicker, FormMessage, Input, Select } from "../ui/index.ts";
import { apiFetch, errorMessage, type AuthUser } from "./api.ts";
import { cropAvatarToDataUrl } from "./avatar-crop.ts";
import { timezoneOptions } from "./timezone.ts";
import styles from "./ProfilePanel.module.css";
import { MaxConnection, type useMaxConnection } from "./MaxConnection.tsx";

export function ProfilePanel({ user, onUserChange, connection }: {
  user: AuthUser;
  connection: ReturnType<typeof useMaxConnection>;
  onUserChange: (user: AuthUser) => void;
}) {
  const options = useMemo(timezoneOptions, []);
  const [timezone, setTimezone] = useState(user.timezone);
  const [maxLink, setMaxLink] = useState(user.maxLink ?? "");
  const [avatarData, setAvatarData] = useState("");
  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState("");
  const [avatarError, setAvatarError] = useState("");
  const [message, setMessage] = useState("");
  const [avatarMessage, setAvatarMessage] = useState("");

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await apiFetch("/api/profile", {
        method: "POST",
        body: JSON.stringify({ timezone, maxLink: maxLink.trim() || null }),
      });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось сохранить профиль."));
      const data = await response.json() as { user: AuthUser };
      onUserChange(data.user);
      setMaxLink(data.user.maxLink ?? "");
      setMessage("Профиль сохранён.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить профиль.");
    } finally {
      setBusy(false);
    }
  }

  async function chooseAvatar(file: File | null) {
    setAvatarError("");
    setAvatarMessage("");
    if (!file) {
      setAvatarData("");
      return;
    }
    try {
      setAvatarData(await cropAvatarToDataUrl(file));
    } catch (reason) {
      setAvatarError(reason instanceof Error ? reason.message : "Не удалось обработать фото.");
    }
  }

  async function uploadAvatar() {
    if (!avatarData) return;
    setAvatarBusy(true);
    setAvatarError("");
    setAvatarMessage("");
    try {
      const response = await apiFetch("/api/profile/avatar", {
        method: "POST",
        body: JSON.stringify({ image: avatarData }),
      });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось сохранить фото."));
      const data = await response.json() as { user: AuthUser };
      onUserChange(data.user);
      setAvatarData("");
      setAvatarMessage("Фото профиля обновлено.");
    } catch (reason) {
      setAvatarError(reason instanceof Error ? reason.message : "Не удалось сохранить фото.");
    } finally {
      setAvatarBusy(false);
    }
  }

  return <div className={styles.layout}>
    <form className={styles.card} onSubmit={saveProfile}>
      <h2>Профиль</h2>
      <Input label="Почта" value={user.email} readOnly />
      <Input label="Логин" value={user.login} readOnly />
      <Select label="Часовой пояс" options={options} value={timezone} onChange={setTimezone} />
      <Input label="Ссылка на аккаунт MAX" value={maxLink} onChange={setMaxLink}
        readOnly={connection.status === "ready"} placeholder="https://max.ru/u/…" inputMode="url"
        hint="В MAX откройте «Контакты», нажмите «+», затем «Пригласить по ссылке» и «Копировать ссылку»." />
      <FormMessage>{error}</FormMessage>
      <FormMessage tone="success">{message}</FormMessage>
      <Button type="submit" variant="primary" loading={busy}>Сохранить профиль</Button>
      <MaxConnection connection={connection} />
    </form>
    <section className={styles.card}>
      <h2>Фото профиля</h2>
      <p className={styles.text}>PNG или JPEG до 2 МБ. Фото обрезается по центру до квадрата.</p>
      <div className={styles.avatarRow}>
        <Avatar
          size="lg"
          name={user.login}
          src={avatarData || (user.avatarPath
            ? "/api/profile/avatar?v=" + encodeURIComponent(user.avatarPath)
            : null)}
          alt={avatarData ? "Предпросмотр фото" : "Фото профиля"}
        />
        <div className={styles.actions}>
          <FilePicker label="Выберите фото" accept="image/png,image/jpeg" maxBytes={2 * 1024 * 1024}
            onChange={(file) => { void chooseAvatar(file); }} />
          <Button variant="primary" loading={avatarBusy} disabled={!avatarData} onClick={() => { void uploadAvatar(); }}>
            Загрузить фото
          </Button>
        </div>
      </div>
      <FormMessage>{avatarError}</FormMessage>
      <FormMessage tone="success">{avatarMessage}</FormMessage>
    </section>
  </div>;
}
