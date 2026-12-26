import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Button, Input } from "../ui/index.ts";
import {
  dailyLimit,
  destinations,
  minutesLabel,
  permitted,
  type Catalog,
  type Mailing,
} from "../../../scripts/admin-model.ts";
import { stamp } from "../lib/format.ts";
import styles from "./Admin.module.css";

type Command = (action: string, values: object) => Promise<boolean>;
const empty: Mailing = {
  id: 0,
  name: "",
  text: "",
  version: "",
  min: 1,
  max: 3,
  targets: [],
  muted: [],
  status: "draft",
};
const statuses = { draft: "Черновик", active: "Включена", archived: "Архив" };

function useAdmin(config: Catalog) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const revision = useRef(config.revision);
  useEffect(() => {
    revision.current = config.revision;
  }, [config.revision]);
  const execute: Command = async (action, values) => {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Max26-Control": "1" },
        body: JSON.stringify({ revision: revision.current, action, ...values }),
        signal: AbortSignal.timeout(65000),
      });
      if (!response.ok)
        throw Error(
          "Не удалось выполнить команду. Проверьте связь с сервером.",
        );
      const result = await response.json();
      if (!result.ok) throw Error(result.error);
      revision.current++;
      setNotice(action === "verify" ? "Проверка завершена" : action==="chat"?"Сохранено. Нажмите «Проверить в MAX» у чата.":"Сохранено");
      return true;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Ошибка сохранения");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { execute, busy, notice, setNotice };
}

function Panel({
  children,
  notice,
  busy,
}: {
  children: ReactNode;
  notice: string;
  busy: boolean;
}) {
  return (
    <section className={styles.panel}>
      {notice && (
        <div role="status" className={styles.notice}>
          {notice}
        </div>
      )}
      {busy && <div role="status">Выполняем команду…</div>}
      <fieldset disabled={busy}>{children}</fieldset>
    </section>
  );
}

function Editor({
  campaign,
  config,
  execute,
  cancel,
}: {
  campaign: Mailing;
  config: Catalog;
  execute: Command;
  cancel: () => void;
}) {
  const [item, setItem] = useState(campaign);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [revision] = useState(config.revision);
  const [hours, setHours] = useState(
    item.min % 60 === 0 && item.max % 60 === 0,
  );
  const unit = hours ? 60 : 1;
  const ready = destinations(config, item).length;
  const update = (patch: Partial<Mailing>) =>
    setItem((prev) => ({ ...prev, ...patch }));
  const choose = (id: string, selected: boolean) => {
    update({
      targets: selected
        ? [...item.targets, id]
        : item.targets.filter((key) => key !== id),
      muted: item.muted.filter((key) => key !== id),
    });
  };
  const src = image || (item.version ? "/banner/" + item.version : "");
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (error || !src) return;
        if (await execute("campaign", { campaign: item, image, revision }))
          cancel();
      }}
    >
      <div className={styles.line}>
        <h2>{item.id ? "Редактирование рассылки" : "Новая рассылка"}</h2>
        <Button onClick={cancel}>Отмена</Button>
      </div>
      <div className={styles.editor}>
        <div className={styles.form}>
          <label>
            Название
            <input
              required
              maxLength={100}
              value={item.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Текст публикации
            <textarea
              required
              maxLength={4000}
              rows={9}
              value={item.text}
              onChange={(e) => update({ text: e.target.value })}
            />
          </label>
          <label>
            Баннер · JPEG, PNG или WebP до 5 МБ
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              required={!item.version}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setError("Проверяем файл…");
                try {
                  if (file.size > 5242880) throw Error();
                  const bitmap = await createImageBitmap(file);
                  bitmap.close();
                  const reader = new FileReader();
                  reader.onload = () => {
                    setImage(String(reader.result));
                    setError("");
                  };
                  reader.readAsDataURL(file);
                } catch {
                  setError("Выберите изображение до 5 МБ");
                }
              }}
            />
          </label>
          {error && <span role="alert">{error}</span>}
          <h3>Интервал между отправками</h3>
          <div className={styles.interval}>
            <label>
              От
              <input
                type="number"
                required
                min={1}
                max={10080 / unit}
                value={item.min / unit || ""}
                onChange={(e) => update({ min: Number(e.target.value) * unit })}
              />
            </label>
            <label>
              До
              <input
                type="number"
                required
                min={Math.max(1, item.min / unit)}
                max={10080 / unit}
                value={item.max / unit || ""}
                onChange={(e) => update({ max: Number(e.target.value) * unit })}
              />
            </label>
            <label>
              Единица
              <select
                value={hours ? "h" : "m"}
                onChange={(e) => {
                  const toHours = e.target.value === "h";
                  if (toHours)
                    update({
                      min: Math.ceil(item.min / 60) * 60,
                      max: Math.ceil(item.max / 60) * 60,
                    });
                  setHours(toHours);
                }}
              >
                <option value="m">Минуты</option>
                <option value="h">Часы</option>
              </select>
            </label>
          </div>
          <small>
            Для постоянного интервала укажите одинаковые значения. Отсчёт после
            каждой успешной отправки этой рассылки.
          </small>
        </div>
        <div className={styles.preview}>
          <h3>Предпросмотр</h3>
          {src && <img src={src} alt="Баннер" />}
          <p>{item.text}</p>
        </div>
      </div>
      <div className={styles.line}>
        <h3>
          Доступно {ready} из {item.targets.length} выбранных
        </h3>
        <Button
          onClick={() =>
            update({
              targets: config.chats.filter(permitted).map((chat) => chat.id),
              muted: [],
            })
          }
        >
          Выбрать доступные
        </Button>
        <Button onClick={() => update({ targets: [], muted: [] })}>
          Снять выбор
        </Button>
      </div>
      {config.chats
        .filter((chat) => !chat.archived)
        .map((chat) => {
          const selected = item.targets.includes(chat.id);
          const muted = item.muted.includes(chat.id);
          return (
            <div key={chat.id} className={styles.target}>
              <label>
                <input
                  type="checkbox"
                  checked={selected}
                  disabled={!selected && !permitted(chat)}
                  onChange={(e) => choose(chat.id, e.target.checked)}
                />
                {chat.name}
              </label>
              {!permitted(chat) ? (
                <Badge variant="warning">Недоступен</Badge>
              ) : (
                selected && (
                  <Button
                    size="sm"
                    onClick={() =>
                      update({
                        muted: muted
                          ? item.muted.filter((key) => key !== chat.id)
                          : [...item.muted, chat.id],
                      })
                    }
                  >
                    {muted ? "Возобновить здесь" : "Приостановить здесь"}
                  </Button>
                )
              )}
            </div>
          );
        })}
      <div className={styles.save}>
        <Button variant="primary" type="submit" disabled={!!error}>
          {item.status === "active"
            ? "Применить к активной рассылке"
            : "Сохранить черновик"}
        </Button>
        <Button onClick={cancel}>Отмена</Button>
      </div>
    </form>
  );
}

export function Mailings({ config }: { config: Catalog }) {
  const admin = useAdmin(config);
  const [edit, setEdit] = useState<Mailing>();
  const [archive, setArchive] = useState(false);
  const start = (item: Mailing) => {
    admin.setNotice("");
    setEdit(item);
    window.scrollTo(0, 0);
  };
  return (
    <Panel {...admin}>
      {edit ? (
        <Editor
          campaign={edit}
          config={config}
          execute={admin.execute}
          cancel={() => setEdit(undefined)}
        />
      ) : (
        <>
          <div className={styles.line}>
            <Button variant="primary" onClick={() => start(empty)}>
              Создать рассылку
            </Button>
            <Button onClick={() => setArchive(!archive)}>
              {archive ? "К рассылкам" : "Архив"}
            </Button>
          </div>
          {config.campaigns
            .filter((item) => (item.status === "archived") === archive)
            .map((item) => {
              const ready = destinations(config, item).length;
              return (
                <article key={item.id} className={styles.item}>
                  <div className={styles.line}>
                    <img src={"/banner/" + item.version} alt={item.name} />
                    <div className={styles.grow}>
                      <h3>{item.name}</h3>
                      <span>
                        {minutesLabel(item)} между отправками · {ready} из{" "}
                        {item.targets.length} чатов
                      </span>
                    </div>
                    <Badge
                      variant={item.status === "active" ? "success" : "neutral"}
                    >
                      {statuses[item.status]}
                    </Badge>
                  </div>
                  <details>
                    <summary>Текст публикации</summary>
                    <p>{item.text}</p>
                  </details>
                  <div className={styles.line}>
                    {archive ? (
                      <Button
                        onClick={() =>
                          admin.execute("restore", { campaign: item })
                        }
                      >
                        Восстановить в черновики
                      </Button>
                    ) : (
                      <>
                        <Button onClick={() => start(item)}>
                          Редактировать
                        </Button>
                        {item.status === "draft" && (
                          <Button
                            variant="success"
                            disabled={!ready}
                            onClick={() =>
                              admin.execute("activate", { campaign: item })
                            }
                          >
                            Запустить в {ready} чатах
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          onClick={() =>
                            admin.execute("archive", { campaign: item })
                          }
                        >
                          В архив
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          {archive &&
            !config.campaigns.some((item) => item.status === "archived") && (
              <p>Архив пуст</p>
            )}
        </>
      )}
    </Panel>
  );
}

export function ChatSettings({ config }: { config: Catalog }) {
  const admin = useAdmin(config);
  const [edit, setEdit] = useState<{
    name: string;
    url: string;
    id?: string;
    revision: number;
  }>();
  const [query, setQuery] = useState("");
  const [archive, setArchive] = useState(false);
  const [review, setReview] = useState(false);
  const items = config.chats.filter(
    (c) =>
      c.archived === archive && (!review||(!c.disabled&&!permitted(c))) &&
      c.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Panel {...admin}>
      <div className={styles.line}>
        <Button
          variant="primary"
          onClick={() =>
            setEdit({ name: "", url: "", revision: config.revision })
          }
        >
          Добавить чат
        </Button>
        <Input
          value={query}
          onChange={setQuery}
          placeholder="Поиск по названию"
          aria-label="Найти площадку"
        />
        {!archive&&<Button onClick={()=>setReview(!review)}>{review?"Все чаты":"Нужна проверка"}</Button>}
        <Button onClick={() => {setArchive(!archive);setReview(false)}}>
          {archive ? "К площадкам" : "Архив"}
        </Button>
        <a
          href="http://127.0.0.1:6080/vnc.html?autoconnect=true"
          target="_blank"
          rel="noreferrer"
        >
          Открыть MAX · QR-вход
        </a>
      </div>
      {edit && (
        <form
          className={styles.form}
          onSubmit={async (e) => {
            e.preventDefault();
            if (
              await admin.execute("chat", {
                chat: edit,
                revision: edit.revision,
              })
            )
              setEdit(undefined);
          }}
        >
          <label>
            Название в MAX
            <input
              required
              maxLength={150}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </label>
          <label>
            Ссылка MAX
            <input
              required
              type="url"
              placeholder="https://web.max.ru/-…"
              value={edit.url}
              onChange={(e) => setEdit({ ...edit, url: e.target.value })}
            />
          </label>
          <div className={styles.line}>
            <Button type="submit" variant="primary">
              Сохранить
            </Button>
            <Button onClick={() => setEdit(undefined)}>Отмена</Button>
          </div>
        </form>
      )}
      {!items.length&&<p>{review?"Нет чатов для проверки":"Чаты не найдены"}</p>}
      {items.map((chat) => {
        const check = chat.check;
        const allowed = permitted(chat);
        const action = (name: string) => admin.execute(name, { chat });
        return (
          <article key={chat.id} className={styles.item}>
            <div className={styles.line}>
              <h3 className={styles.grow}>{chat.name}</h3>
              <Badge
                variant={
                  chat.disabled
                    ? "neutral"
                    : check.status === "existing"
                      ? "info"
                      : allowed
                        ? "success"
                        : ["restricted", "join", "denied"].includes(
                              check.status,
                            )
                          ? "danger"
                          : "warning"
                }
              >
                {chat.disabled
                  ? "Отключён"
                  : check.status === "existing"
                    ? "Из текущей очереди"
                    : allowed
                      ? check.status==="review"?"✓ Доступен · подтверждено вручную":"✓ Доступен"
                      : check.reason}
              </Badge>
            </div>
            <div className={styles.line}>
              <a href={chat.url} target="_blank" rel="noreferrer">
                Открыть в MAX
              </a>
              <small>
                {check.at
                  ? stamp(check.at) + " · Новосибирск"
                  : "Проверка ожидается"}
              </small>
              {check.actual && check.actual !== chat.name && (
                <b>В MAX — {check.actual}</b>
              )}
            </div>
            <details>
              <summary>Описание и закрепы · {check.pins.length}</summary>
              {dailyLimit(check)&&<p>Лимит на все рассылки вместе — один пост за 24 часа.</p>}
              <p>{check.description || "Описание недоступно"}</p>
              {check.pins.map((pin, index) => (
                <p key={index}>Закреп {index+1} · {pin==="Photo"?"Фото без текста":pin}</p>
              ))}
              {check.incomplete && (
                <b>Проверка неполная. Сверьте правила в MAX.</b>
              )}
              {check.status === "review" && (
                <p>
                  {chat.approved ? "Разрешение подтверждено" : check.reason}
                </p>
              )}
            </details>
            <div className={styles.line}>
              {archive ? (
                <Button onClick={() => action("archiveChat")}>
                  Восстановить отключённым
                </Button>
              ) : (
                <>
                  <Button onClick={() => action("verify")}>
                    Проверить в MAX
                  </Button>
                  {check.status === "review" && !chat.approved && (
                    <Button onClick={() => action("approve")}>
                      Подтверждаю разрешение на рекламу и ссылки
                    </Button>
                  )}
                  <Button
                    onClick={() => {
                      setEdit({ ...chat, revision: config.revision });
                      window.scrollTo(0, 0);
                    }}
                  >
                    Изменить
                  </Button>
                  <Button onClick={() => action("toggle")}>
                    {chat.disabled ? "Включить" : "Отключить для всех"}
                  </Button>
                  <Button variant="ghost" onClick={() => action("archiveChat")}>
                    В архив
                  </Button>
                </>
              )}
            </div>
          </article>
        );
      })}
    </Panel>
  );
}
