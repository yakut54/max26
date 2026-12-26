import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Banner, Button, Checkbox, ConfirmDialog, DateTimePicker, Disclosure, FilePicker, Heading, Input, Link, NumberInput, PreviewImage, Select, Textarea } from "../ui/index.ts";
import {
  crossesMidnight,
  dailyLimit,
  defaultWindow,
  destinations,
  minutesLabel,
  permitted,
  scheduleLabel,
  type Catalog,
  type Mailing,
} from "../../../scripts/admin-model.ts";
import { stamp } from "../lib/format.ts";
import styles from "./Admin.module.css";

type Command = (action: string, values: object) => Promise<boolean>;
// The coming quarter of an hour: the default for a new start or end of a campaign.
const nextQuarter = () => Math.floor(Date.now() / 900000) * 900000 + 900000;
const month = 30 * 86400000;
const empty: Mailing = {
  id: 0,
  name: "",
  text: "",
  version: "",
  min: 1,
  max: 3,
  start: defaultWindow.start,
  end: defaultWindow.end,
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
      if (action === "campaign" && "image" in values && values.image === null) {
        setNotice("Баннер удалён. Рассылка сохранена в черновиках.");
      } else {
        setNotice(action === "verify" ? "Проверка завершена" : action==="chat"?"Сохранено. Нажмите «Проверить в MAX» у чата.":"Сохранено");
      }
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
  const [item, setItem] = useState<Mailing>({
    ...campaign,
    start: campaign.start ?? defaultWindow.start,
    end: campaign.end ?? defaultWindow.end,
  });
  const [image, setImage] = useState("");
  const [banner, setBanner] = useState<File | null>(null);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setError("");
    setImage("");
    if (!banner) return;
    const reader = new FileReader();
    reader.onload = () => setImage(String(reader.result));
    reader.onerror = () => setError("Не удалось прочитать баннер. Выберите другой файл.");
    reader.readAsDataURL(banner);
    return () => reader.abort();
  }, [banner]);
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
  const src = banner ? image : item.version && !removeBanner ? "/banner/" + item.version : "";
  const active = item.status === "active";
  // The daily sending time. Equal bounds mean the whole day.
  const start = item.start ?? defaultWindow.start;
  const end = item.end ?? defaultWindow.end;
  const limited = !(item.start === 0 && item.end === 0);
  const replacing = !!item.version && !!banner;
  const shared = config.campaigns.some(c => c.id !== item.id && c.version === item.version);
  const actionLabel = removeBanner
    ? active ? "Удалить баннер и остановить рассылку" : "Удалить баннер"
    : "Заменить баннер";
  const save = async () => {
    const saved = await execute("campaign", { campaign: item, image: removeBanner ? null : image, revision });
    if (saved) cancel();
    return saved;
  };
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        if (error || (!src && (banner || !item.id))) return;
        if (removeBanner || replacing) setConfirming(true);
        else await save();
      }}
    >
      <div className={styles.line}>
        <Heading level={2}>{item.id ? "Редактирование рассылки" : "Новая рассылка"}</Heading>
        <Button onClick={cancel}>Отмена</Button>
      </div>
      <div className={styles.editor}>
        <div className={styles.form}>
          <Input label="Название" required maxLength={100} value={item.name}
            onChange={name => update({ name })} />
          <Textarea label="Текст публикации" required maxLength={4000} rows={9} value={item.text}
            onChange={text => update({ text })} />
          <FilePicker
            label="Баннер"
            hint="JPEG, PNG или WebP до 5 МБ"
            accept="image/jpeg,image/png,image/webp"
            maxBytes={5 * 1024 * 1024}
            required={!item.id}
            emptyText={item.version && !removeBanner ? "Используется текущий баннер" : undefined}
            onChange={file => {setBanner(file); setRemoveBanner(false)}}
            validate={async file => {
              try {
                const bitmap = await createImageBitmap(file);
                bitmap.close();
              } catch {
                return "Изображение повреждено. Выберите другой баннер.";
              }
            }}
          />
          {item.version && !banner && <Button variant="ghost" onClick={() => setRemoveBanner(!removeBanner)}>
            {removeBanner ? "Отменить удаление" : "Удалить текущий баннер"}
          </Button>}
          {removeBanner && <Banner tone="warning">
            {active ? "После удаления рассылка остановится и перейдёт в черновики." : "Для запуска черновика понадобится новый баннер."}
          </Banner>}
          {replacing && <Banner tone="info">После сохранения рассылка будет использовать новый баннер.</Banner>}
          {error && <span role="alert">{error}</span>}
          <Heading level={3}>Интервал между отправками</Heading>
          <div className={styles.interval}>
            <NumberInput label="От" required min={1} max={10080 / unit}
              value={item.min / unit || ""}
              onChange={value => update({ min: Number(value) * unit })} />
            <NumberInput label="До" required min={Math.max(1, item.min / unit)} max={10080 / unit}
              value={item.max / unit || ""}
              onChange={value => update({ max: Number(value) * unit })} />
            <Select label="Единица" value={hours ? "h" : "m"}
              options={[{value:"m",label:"Минуты"},{value:"h",label:"Часы"}]}
              onChange={value => {
                const toHours = value === "h";
                if (toHours) update({
                  min: Math.ceil(item.min / 60) * 60,
                  max: Math.ceil(item.max / 60) * 60,
                });
                setHours(toHours);
              }}
            />
          </div>
          <small>
            Для постоянного интервала укажите одинаковые значения. Отсчёт после
            каждой успешной отправки этой рассылки.
          </small>
          <Heading level={3}>Расписание</Heading>
          <Checkbox checked={item.startsAt !== undefined}
            onChange={on => update({ startsAt: on ? nextQuarter() : undefined })}>
            Начать в указанное время
          </Checkbox>
          {item.startsAt !== undefined && (
            <DateTimePicker kind="datetime" label="Начало действия" value={item.startsAt}
              max={item.endsAt === undefined ? undefined : item.endsAt - 60000}
              onChange={startsAt => update({ startsAt })} />
          )}
          <Checkbox checked={item.endsAt !== undefined}
            onChange={on => update({ endsAt: on
              ? (item.startsAt ?? nextQuarter()) + month
              : undefined })}>
            Остановить в указанное время
          </Checkbox>
          {item.endsAt !== undefined && (
            <DateTimePicker kind="datetime" label="Окончание действия" value={item.endsAt}
              min={item.startsAt === undefined ? undefined : item.startsAt + 60000}
              onChange={endsAt => update({ endsAt })} />
          )}
          <Checkbox checked={limited}
            onChange={on => update(on
              ? { start: defaultWindow.start, end: defaultWindow.end }
              : { start: 0, end: 0 })}>
            Отправлять только в указанное время
          </Checkbox>
          {limited && (
            <div className={styles.window}>
              <DateTimePicker kind="time" label="С" value={start} exclude={end}
                onChange={start => update({ start })} />
              <DateTimePicker kind="time" label="До" value={end} exclude={start}
                hint={crossesMidnight({ ...item, start, end }) ? "На следующий день" : undefined}
                onChange={end => update({ end })} />
            </div>
          )}
          <small>
            Время новосибирское (UTC+7). Без ограничений рассылка отправляет
            круглосуточно с момента запуска.
          </small>
        </div>
        <div className={styles.preview}>
          <Heading level={3}>Предпросмотр</Heading>
          {src && <PreviewImage src={src} alt="Баннер" />}
          <p>{item.text}</p>
        </div>
      </div>
      <div className={styles.line}>
        <Heading level={3}>
          Доступно {ready} из {item.targets.length} выбранных
        </Heading>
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
              <Checkbox checked={selected} disabled={!selected && !permitted(chat)}
                onChange={checked => choose(chat.id, checked)}>
                {chat.name}
              </Checkbox>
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
        <Button variant={removeBanner ? "danger" : "primary"} type="submit" disabled={!!error || (!!banner || !item.id) && !src}>
          {removeBanner || replacing ? actionLabel : active
            ? "Применить к активной рассылке"
            : "Сохранить черновик"}
        </Button>
        <Button onClick={cancel}>Отмена</Button>
      </div>
      {confirming && <ConfirmDialog
        title={removeBanner ? "Удалить баннер?" : "Заменить баннер?"}
        confirmLabel={actionLabel}
        onConfirm={save}
        onCancel={() => setConfirming(false)}
      >
        {removeBanner && active && <p>Рассылка «{item.name}» остановится и перейдёт в черновики.</p>}
        {shared
          ? <p>Другие рассылки используют этот баннер. Он останется в журнале.</p>
          : <p>Прежний баннер исчезнет из журнала. Восстановить его в панели нельзя.</p>}
        {removeBanner && <p>Чтобы запустить рассылку, загрузите новый баннер и нажмите «Запустить».</p>}
      </ConfirmDialog>}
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
                    {item.version && <PreviewImage src={"/banner/" + item.version} alt={item.name} />}
                    <div className={styles.grow}>
                      <Heading level={3}>{item.name}</Heading>
                      {!item.version && <Badge variant="warning">Добавьте баннер</Badge>}
                      <span>
                        {minutesLabel(item)} между отправками · {scheduleLabel(item)} ·{" "}
                        {ready} из {item.targets.length} чатов
                      </span>
                    </div>
                    <Badge
                      variant={item.status === "active" ? "success" : "neutral"}
                    >
                      {statuses[item.status]}
                    </Badge>
                  </div>
                  <Disclosure title="Текст публикации">
                    <p>{item.text}</p>
                  </Disclosure>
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
                            disabled={!ready || !item.version}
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
        <Link
          href="http://127.0.0.1:6080/vnc.html?autoconnect=true"
          target="_blank"
          rel="noreferrer"
        >
          Открыть MAX · QR-вход
        </Link>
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
          <Input label="Название в MAX" required maxLength={150} value={edit.name}
            onChange={name => setEdit({ ...edit, name })} />
          <Input label="Ссылка MAX" required type="url" placeholder="https://web.max.ru/-…" value={edit.url}
            onChange={url => setEdit({ ...edit, url })} />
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
              <Heading level={3} className={styles.grow}>{chat.name}</Heading>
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
              <Link href={chat.url} target="_blank" rel="noreferrer">
                Открыть в MAX
              </Link>
              <small>
                {check.at
                  ? stamp(check.at) + " · Новосибирск"
                  : "Проверка ожидается"}
              </small>
              {check.actual && check.actual !== chat.name && (
                <b>В MAX — {check.actual}</b>
              )}
            </div>
            <Disclosure title={<>Описание и закрепы · {check.pins.length}</>}>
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
            </Disclosure>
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
