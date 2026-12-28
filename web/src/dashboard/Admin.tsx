import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge, Banner, Button, Card, Checkbox, ConfirmDialog, Dialog, Disclosure, FilePicker, Grid, Heading, Input, Link, NumberInput, PreviewImage, Row, SaveBar, Select, Textarea } from "../ui/index.ts";
import {
  dailyLimit,
  defaultWindow,
  destinations,
  minutesLabel,
  permitted,
  windowLabel,
  scheduleLabel,
  type Catalog,
  type ChatEdit,
  type Mailing,
} from "../../../scripts/admin-model.ts";
import { stamp } from "../lib/format.ts";
import styles from "./Admin.module.css";
import { ScheduleFields, TimeWindowFields } from "./ScheduleFields.tsx";
import { ChatTargets } from "./ChatTargets.tsx";
import { ChatPages } from "./ChatPages.tsx";
import { useMailingControl } from "./hooks.ts";
import { PublicationControl, PublicationStartDialog } from "./PublicationCard.tsx";
import { publicationNotice } from "./control.ts";
import type { Report } from "./report.ts";
import { useToast } from "../ui/Toast.tsx";

type Command = (action: string, values: object, successMessage?:string) => Promise<boolean>;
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

export function useAdmin(config: Catalog) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const notify = useToast();
  const [preview,setPreview]=useState<{kind:import("../../../scripts/autopost-model.ts").Kind;source:string;text:string;photoCount:number}>();
  const revision = useRef(config.revision);
  useEffect(() => {
    revision.current = config.revision;
  }, [config.revision]);
  const execute: Command = async (action, values, successMessage) => {
    setBusy(true);
    setFailure("");
    const checking = action === "autopostCheck" || action === "verify" || action === "autopostStart";
    const dismiss = notify(checking ? "Проверяем в MAX…" : "Выполняем команду…", "info", 0);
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
      if(action==="autopostPreview"){
        setPreview(result.preview);
        return true;
      }
      revision.current++;
      if (successMessage) notify(successMessage);
      else if (action === "deleteCampaign") notify("Рассылка удалена. История отправок сохранена.");
      else if (action === "campaign" && "image" in values && values.image === null) {
        notify("Баннер удалён. Рассылка сохранена в черновиках.");
      } else {
        notify(action === "autopostCheck" ? "Редактор канала доступен" :
          action === "verify" ? "Проверка завершена" : action==="chat" && result.preview?.check?.status==="unknown"?"Сохранено. Нажмите «Проверить в MAX» у чата.":"Сохранено");
      }
      return true;
    } catch (error) {
      const message=error instanceof Error ? error.message : "Ошибка сохранения";
      setFailure(message);
      notify(message, "danger");
      return false;
    } finally {
      dismiss();
      setBusy(false);
    }
  };
  return { execute, busy, preview, failure, clearFailure:()=>setFailure("") };
}

export function Panel({
  children,
  busy,
}: {
  children: ReactNode;
  busy: boolean;
}) {
  return (
    <section className={styles.panel}>
      <fieldset disabled={busy}>{children}</fieldset>
    </section>
  );
}

function sameSelection(current:string[], original:string[]) {
  const ids = new Set(original);
  return current.length === original.length && current.every(id=>ids.has(id));
}

const editableFields = ["name","text","min","max","start","end","startsAt","endsAt"] as const;

function Editor({
  campaign,
  config,
  admin,
  cancel,
}: {
  campaign: Mailing;
  config: Catalog;
  admin: ReturnType<typeof useAdmin>;
  cancel: () => void;
}) {
  const {execute,busy}=admin;
  const [original] = useState<Mailing>({
    ...campaign,
    start: campaign.start ?? defaultWindow.start,
    end: campaign.end ?? defaultWindow.end,
  });
  const [item, setItem] = useState(original);
  const [formVersion, setFormVersion] = useState(0);
  const [closing, setClosing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addedUrl, setAddedUrl] = useState("");
  const added = config.chats.find(chat => chat.url === addedUrl);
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
  const [revision,setRevision] = useState(config.revision);
  const [hours, setHours] = useState(
    item.min % 60 === 0 && item.max % 60 === 0,
  );
  const unit = hours ? 60 : 1;
  const update = (patch: Partial<Mailing>) =>
    setItem((prev) => ({ ...prev, ...patch }));
  const src = banner ? image : item.version && !removeBanner ? "/banner/" + item.version : "";
  const active = item.status === "active";
  const changed = !!banner || removeBanner ||
    editableFields.some(key => item[key] !== original[key]) ||
    !sameSelection(item.targets,original.targets) || !sameSelection(item.muted,original.muted);
  const canSave = changed && !busy && !error && (!!src || (!banner && !!item.id));
  function discard() {
    setItem(original);
    setHours(original.min % 60 === 0 && original.max % 60 === 0);
    setBanner(null);
    setRemoveBanner(false);
    setFormVersion(version=>version+1);
  }
  async function changeChat(action:"chat"|"verify"|"approve", chat:ChatEdit) {
    if(!await execute(action,{revision,chat})) return;
    setRevision(revision+1);
    if(action==="chat"){
      const url=new URL(chat.url);
      setAddedUrl(url.origin+url.pathname);
      setAdding(false);
    }
  }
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
    <>
    <form
      key={formVersion}
      onSubmit={async (event) => {
        event.preventDefault();
        if (!canSave) return;
        if (removeBanner || replacing) setConfirming(true);
        else await save();
      }}
    >
      <Row className={styles.line}>
        <Heading level={2}>{item.id ? "Редактирование рассылки" : "Новая рассылка"}</Heading>
        <Button onClick={()=>changed?setClosing(true):cancel()}>Закрыть</Button>
      </Row>
      <Grid columns="editor" className={styles.editorGrid}>
        <Card as="div" className={styles.form}>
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
          <ScheduleFields item={item} update={update} />
        </Card>
        <Card as="div" className={styles.preview}>
          <Heading level={3}>Предпросмотр</Heading>
          {src && <PreviewImage src={src} alt="Баннер" />}
          <p>{item.text}</p>
        </Card>
      </Grid>
      <ChatTargets config={config} item={item} update={update} onAdd={()=>{
        admin.clearFailure();
        setAdding(true);
      }}>
        {addedUrl && <Banner tone="info">
          <b>{added?.name ?? "Обновляем список чатов…"}</b>
          {added && (permitted(added)
            ? <Button onClick={()=>{
                if(!item.targets.includes(added.id)) update({targets:[...item.targets,added.id]});
                setAddedUrl("");
              }}>Выбрать чат</Button>
            : <>
              <span>{added.check.reason}</span>
              <Button disabled={revision!==config.revision} onClick={()=>changeChat("verify",added)}>Проверить в MAX</Button>
              {added.check.status==="review" && !added.approved &&
                <Button disabled={revision!==config.revision} onClick={()=>changeChat("approve",added)}>Подтверждаю разрешение на рекламу и ссылки</Button>}
            </>)}
          <Button onClick={()=>setAddedUrl("")}>Закрыть</Button>
        </Banner>}
      </ChatTargets>
      {changed && <SaveBar onDiscard={discard}>
        <Button variant={removeBanner ? "danger" : "primary"} type="submit" disabled={!canSave}>
          Сохранить
        </Button>
      </SaveBar>}
      {closing && <ConfirmDialog title="Закрыть без сохранения?" confirmLabel="Закрыть без сохранения"
        onConfirm={async()=>{cancel();return true;}} onCancel={()=>setClosing(false)}>
        <p>Несохранённые изменения рассылки будут потеряны.</p>
      </ConfirmDialog>}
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
    {adding && <Dialog title="Добавить чат" busy={busy} onCancel={()=>setAdding(false)}>
      <p>Сначала сохраните чат. После проверки в MAX выберите его для рассылки.</p>
      <ChatForm initial={{name:"",url:"",revision,campaignIds:[]}}
        onSave={chat=>changeChat("chat",chat)} onCancel={()=>setAdding(false)}/>
      {admin.failure && <p role="alert">{admin.failure}</p>}
    </Dialog>}
    </>
  );
}

type ArchiveProps = { archive:boolean; onArchiveChange:()=>void };
type MailingProps = { report: Report; online: boolean; now: number; locked: boolean };

function MailingActions({report,online,now,locked,item}:MailingProps & {item:Mailing}) {
  const {view,run}=useMailingControl(report,item.id,online,now);
  const button=view.button;
  return button ? <PublicationControl title={"Рассылка "+item.id} action={button.action}
    loading={button.loading} disabled={locked || (button.action==="resume" && !!report.pending)}
    onClick={()=>run(button.action)}/> : null;
}

export function Mailings(props: MailingProps & ArchiveProps) {
  const config=props.report.config!;
  const [removing,setRemoving]=useState<Mailing>();
  const [starting,setStarting]=useState<Mailing>();
  const recipients = starting ? destinations(config,starting) : [];
  const admin = useAdmin(config);
  const [edit, setEdit] = useState<Mailing>();
  const {archive,onArchiveChange}=props;
  const start = (item: Mailing) => {
    setEdit(item);
    window.scrollTo(0, 0);
  };
  return (
    <Panel {...admin}>
      {edit ? (
        <Editor
          campaign={edit}
          config={config}
          admin={admin}
          cancel={() => setEdit(undefined)}
        />
      ) : (
        <>
          <Row className={styles.line}>
            <Button variant="primary" onClick={() => start(empty)}>
              Создать рассылку
            </Button>
            <Button onClick={onArchiveChange}>
              {archive ? "К рассылкам" : "Архив"}
            </Button>
          </Row>
          {config.campaigns
            .filter((item) => (item.status === "archived") === archive)
            .map((item) => {
              const ready = destinations(config, item).length;
              const paused=!!props.report.pauses?.[item.id] || props.report.queues?.[item.id]?.pausedAt!=null;
              return (
                <Card as="article" key={item.id} className={styles.item}>
                  <Row className={styles.line}>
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
                      {item.status==="active" && paused ? "На паузе" : statuses[item.status]}
                    </Badge>
                  </Row>
                  <Disclosure title="Текст публикации">
                    <p>{item.text}</p>
                  </Disclosure>
                  <Row className={styles.line}>
                    {archive ? (
                      <><Button
                        onClick={() =>
                          admin.execute("restore", { campaign: item })
                        }
                      >
                        Восстановить в черновики
                      </Button>
                      <Button variant="ghost" onClick={()=>setRemoving(item)}>Удалить навсегда</Button></>
                    ) : (
                      <>
                        {item.status==="active" && <MailingActions {...props} item={item}/>}
                        <Button onClick={() => start(item)}>
                          Редактировать
                        </Button>
                        {item.status === "draft" && (
                          <Button
                            variant="success"
                            disabled={!ready || !item.version}
                            onClick={() => setStarting(item)}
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
                  </Row>
                </Card>
              );
            })}
          {starting && <PublicationStartDialog title={"Запустить рассылку «"+starting.name+"»?"}
            recipient={"Чатов к отправке — "+recipients.length}
            schedule={scheduleLabel(starting)}
            onCancel={()=>setStarting(undefined)}
            onConfirm={async()=>{
              const saved=await admin.execute("activate",{campaign:starting},
                publicationNotice("Рассылка "+starting.id,"start"));
              setStarting(undefined);
              return saved;
            }}>
            <p>Интервал между отправками — {minutesLabel(starting)}.</p>
            <Disclosure title="Список чатов">
              <ul>{config.chats.filter(chat=>recipients.includes(chat.id)).map(chat=>
                <li key={chat.id}>{chat.name}</li>)}</ul>
            </Disclosure>
          </PublicationStartDialog>}
          {removing && <ConfirmDialog title={"Удалить рассылку «"+removing.name+"»?"}
            confirmLabel="Удалить навсегда" onCancel={()=>setRemoving(undefined)}
            onConfirm={async()=>{
              const saved=await admin.execute("deleteCampaign",{campaign:removing});
              setRemoving(undefined);
              return saved;
            }}>
            <p>Настройки рассылки будут удалены. История отправок сохранится.</p>
            {removing.version && <p>{config.campaigns.some(item=>item.id!==removing.id && item.version===removing.version)
              ? "Баннер используется в другой рассылке и сохранится."
              : "Баннер будет удалён. В журнале останется текст публикации."}</p>}
          </ConfirmDialog>}
          {archive &&
            !config.campaigns.some((item) => item.status === "archived") && (
              <p>Архив пуст</p>
            )}
        </>
      )}
    </Panel>
  );
}

type ChatDraft = ChatEdit & { revision:number; campaignIds:number[] };

function ChatForm({ initial, active, onSave, onCancel }: {
  initial:ChatDraft;
  active?:Mailing[];
  onSave:(edit:ChatDraft)=>Promise<void>;
  onCancel:()=>void;
}) {
  const [edit,setEdit]=useState(initial);
  return <form className={styles.form} onSubmit={event=>{
    event.preventDefault();
    void onSave(edit);
  }}>
    <Input label="Название в MAX" required maxLength={150} value={edit.name}
      onChange={name => setEdit({ ...edit, name })} />
    <Input label="Ссылка MAX" required type="url" placeholder="https://web.max.ru/-…" value={edit.url}
      onChange={url => setEdit({ ...edit, url })} />
    {active && <>
    <Select label="Частота отправки" value={edit.dailyWindow?"daily":"regular"}
      options={[
        {value:"regular",label:"По расписанию рассылки"},
        {value:"daily",label:"Один раз в сутки"},
      ]}
      onChange={mode=>setEdit({...edit,dailyWindow:mode==="daily"?{start:1140,end:1200}:null})} />
    {edit.dailyWindow && <>
      <TimeWindowFields {...edit.dailyWindow}
        update={patch=>setEdit({...edit,dailyWindow:{...edit.dailyWindow!,...patch}})} />
      <small>Новосибирск · UTC+7. Один пост за 24 часа на все выбранные рассылки.</small>
      <Heading level={3}>Рассылки</Heading>
      {active.map(c=><Checkbox key={c.id} checked={edit.campaignIds.includes(c.id)}
        onChange={checked=>setEdit({...edit,campaignIds:checked
          ? [...edit.campaignIds,c.id] : edit.campaignIds.filter(id=>id!==c.id)})}>
        Рассылка {c.id} · {c.name} · {windowLabel(c)}
        {edit.id && c.muted.includes(edit.id) && " · На паузе в этом чате"}
      </Checkbox>)}
      {!active.length && <Banner tone="warning">Сначала запустите рассылку.</Banner>}
      {active.length>0 && !edit.campaignIds.length && <small>Выберите хотя бы одну рассылку.</small>}
      {!edit.id && <small>После сохранения нажмите «Проверить в MAX». До проверки чат не войдёт в очередь.</small>}
    </>}
    </>}
    <Row className={styles.line}>
      <Button type="submit" variant="primary" disabled={!!edit.dailyWindow&&!edit.campaignIds.length}>
        Сохранить
      </Button>
      <Button onClick={onCancel}>Отмена</Button>
    </Row>
  </form>;
}

export function ChatSettings({ config,archive,onArchiveChange }: { config: Catalog } & ArchiveProps) {
  const admin = useAdmin(config);
  const [edit, setEdit] = useState<ChatDraft>();
  const active=config.campaigns.filter(c=>c.status==="active");
  const [query, setQuery] = useState("");
  const [review, setReview] = useState(false);
  const items = config.chats.filter(
    (c) =>
      c.archived === archive && (!review||(!c.disabled&&!permitted(c))) &&
      c.name.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Panel {...admin}>
      <Row className={styles.line}>
        <Button
          variant="primary"
          onClick={() =>
            setEdit({ name: "", url: "", revision: config.revision,
              campaignIds:active.length===1?[active[0].id]:[] })
          }
        >
          Добавить чат
        </Button>
        <Input
          value={query}
          onChange={setQuery}
          clearable
          placeholder="Поиск по названию"
          aria-label="Найти площадку"
        />
        {!archive&&<Button onClick={()=>setReview(!review)}>{review?"Все чаты":"Нужна проверка"}</Button>}
        <Button onClick={() => {onArchiveChange();setReview(false)}}>
          {archive ? "К площадкам" : "Архив"}
        </Button>
        <Link
          href="http://127.0.0.1:6080/vnc.html?autoconnect=true"
          target="_blank"
          rel="noreferrer"
        >
          Открыть MAX · QR-вход
        </Link>
      </Row>
      {edit && <ChatForm key={edit.id??"new"} initial={edit} active={active}
        onSave={async chat=>{
          if(await admin.execute("chat",{chat,revision:chat.revision})) setEdit(undefined);
        }} onCancel={()=>setEdit(undefined)}/>}
      {!items.length&&<p>{review?"Нет чатов для проверки":"Чаты не найдены"}</p>}
      <ChatPages key={JSON.stringify([query,review])} items={items} pageSize={4}>
      {rows=>rows.map((chat) => {
        const check = chat.check;
        const allowed = permitted(chat);
        const action = (name: string) => admin.execute(name, { chat });
        return (
          <Card as="article" key={chat.id} className={styles.item}>
            <Row className={styles.line}>
              <Heading level={3} className={styles.grow}>{chat.name}</Heading>
              {chat.dailyWindow && <Badge variant="info">Раз в сутки · {windowLabel(chat.dailyWindow)}</Badge>}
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
            </Row>
            <Row className={styles.line}>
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
            </Row>
            <Disclosure title={<>Описание и закрепы · {check.pins.length}</>}>
              {(chat.dailyWindow||dailyLimit(check))&&<p>Лимит на все рассылки вместе — один пост за 24 часа.</p>}
              {chat.dailyWindow&&<p>Время отправки {windowLabel(chat.dailyWindow)} по Новосибирску.</p>}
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
            <Row className={styles.line}>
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
                      setEdit({id:chat.id,name:chat.name,url:chat.url,dailyWindow:chat.dailyWindow,
                        campaignIds:active.filter(c=>c.targets.includes(chat.id)).map(c=>c.id),
                        revision:config.revision});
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
            </Row>
          </Card>
        );
      })}
      </ChatPages>
    </Panel>
  );
}
