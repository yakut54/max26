import { useMemo, useState, type FormEvent } from "react";
import { Avatar, Button, Card, ConfirmDialog, FilePicker, FormMessage, Grid, Input, Row, Select } from "../ui/index.ts";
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
  const [processing, setProcessing] = useState(false);
  const [deleting, setDeleting] = useState(false);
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
    setAvatarData("");
    if (!file) return;
    setProcessing(true);
    try {
      setAvatarData(await cropAvatarToDataUrl(file));
    } catch (reason) {
      setAvatarError(reason instanceof Error ? reason.message : "Не удалось обработать фото.");
    } finally {
      setProcessing(false);
    }
  }

  async function changeAvatar(remove: boolean) {
    if (remove ? !user.avatarPath : !avatarData) return false;
    setAvatarBusy(true);
    setAvatarError("");
    setAvatarMessage("");
    try {
      const response = remove
        ? await apiFetch("/api/profile/avatar?v=" + encodeURIComponent(user.avatarPath!), { method: "DELETE" })
        : await apiFetch("/api/profile/avatar", { method: "POST", body: JSON.stringify({ image: avatarData }) });
      if (!response.ok) throw Error(await errorMessage(response, "Не удалось изменить фото."));
      const data = await response.json() as { user: AuthUser };
      onUserChange(data.user);
      setAvatarData("");
      setAvatarMessage(remove ? "Фото удалено." : "Фото профиля обновлено.");
      setDeleting(false);
      return true;
    } catch (reason) {
      setAvatarError(reason instanceof Error ? reason.message : "Не удалось изменить фото.");
      return false;
    } finally {
      setAvatarBusy(false);
    }
  }

  return <Grid>
    <form onSubmit={saveProfile}>
      <Card as="div" title="Профиль">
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
      </Card>
    </form>
    <Card title="Фото профиля">
      <p className={styles.text}>Фото обрезается по центру. Проверьте, как оно выглядит в круге.</p>
      <div className={styles.avatarRow}>
        <Avatar
          size="lg"
          name={user.login}
          src={avatarData || (user.avatarPath
            ? "/api/profile/avatar?v=" + encodeURIComponent(user.avatarPath)
            : null)}
          alt={avatarData ? "Предпросмотр фото" : "Фото профиля"}
        />
        <div className={styles.picker}>
          <FilePicker key={user.avatarPath} label="Новое фото" hint="PNG или JPEG до 2 МБ"
            accept="image/png,image/jpeg" maxBytes={2 * 1024 * 1024} disabled={processing || avatarBusy}
            onChange={(file) => { void chooseAvatar(file); }} />
        </div>
      </div>
      <Row className={styles.actions}>
        <Button variant="primary" loading={avatarBusy && !deleting} disabled={!avatarData || processing || avatarBusy}
          onClick={() => { void changeAvatar(false); }}>
          Сохранить фото
        </Button>
        {user.avatarPath && !avatarData && <Button disabled={processing || avatarBusy} onClick={() => setDeleting(true)}>
          Удалить фото
        </Button>}
      </Row>
      {deleting && <ConfirmDialog title="Удалить фото профиля?" confirmLabel="Удалить фото"
        onCancel={() => setDeleting(false)} onConfirm={() => changeAvatar(true)}>
        <p>Файл удалится с сервера. Вместо фото появится первая буква логина.</p>
      </ConfirmDialog>}
      <FormMessage>{avatarError}</FormMessage>
      <FormMessage tone="success">{avatarMessage}</FormMessage>
    </Card>
  </Grid>;
}
