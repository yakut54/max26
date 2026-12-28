import { useEffect, useState } from "react";
import { Banner, Button, Card, ConfirmDialog, FilePicker, Grid, Heading, Input, NumberInput, PreviewImage, Row, SaveBar, Select, Textarea } from "../../ui/index.ts";
import { defaultWindow, type Catalog, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import styles from "../shared/Admin.module.css";
import { ScheduleFields } from "../shared/ScheduleFields.tsx";
import { useEditorChats } from "./useEditorChats.tsx";
import { useAdmin } from "../shared/Admin.tsx";

function sameSelection(current:string[], original:string[]) {
  const ids = new Set(original);
  return current.length === original.length && current.every(id=>ids.has(id));
}

const editableFields = ["name","text","min","max","start","end","startsAt","endsAt"] as const;

export function Editor({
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

  const [hours, setHours] = useState(
    item.min % 60 === 0 && item.max % 60 === 0,
  );
  const unit = hours ? 60 : 1;
  const update = (patch: Partial<Mailing>) =>
    setItem((prev) => ({ ...prev, ...patch }));
  const {revision,targets,dialog}=useEditorChats(config,item,admin,update);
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
      {targets}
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
    {dialog}
    </>
  );
}
