import { useState } from "react";
import { Button, Card, ConfirmDialog, Grid, Heading, Input, NumberInput, PreviewImage, Row, SaveBar, Select, Textarea } from "../../ui/index.ts";
import { defaultWindow, type Catalog, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import { bannerVersions, dailyBannerVersion } from "../../../../scripts/admin/banners.ts";
import { MailingBanners, bannerSrc } from "./MailingBanners.tsx";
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

  const [originalBanners] = useState(() => bannerVersions(original));
  const [banners,setBanners] = useState(originalBanners);
  const [loading,setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [hours, setHours] = useState(
    item.min % 60 === 0 && item.max % 60 === 0,
  );
  const unit = hours ? 60 : 1;
  const update = (patch: Partial<Mailing>) =>
    setItem((prev) => ({ ...prev, ...patch }));
  const {revision,targets,dialog}=useEditorChats(config,item,admin,update);
  const mode = item.bannerMode ?? "random";
  const changedBanners = banners.length !== originalBanners.length ||
    banners.some((value,index) => value !== originalBanners[index]);
  const unchangedRotation = !changedBanners && mode === original.bannerMode;
  const preview = unchangedRotation ? dailyBannerVersion(item,Date.now()) : banners[0];
  const active = item.status === "active";
  const removed = originalBanners.filter(value => !banners.includes(value));
  const removeBanner = !banners.length && !!removed.length;
  const changed = changedBanners || (banners.length > 1 && mode !== (original.bannerMode ?? "random")) ||
    editableFields.some(key => item[key] !== original[key]) ||
    !sameSelection(item.targets,original.targets) || !sameSelection(item.muted,original.muted);
  const canSave = changed && !busy && !loading && (!!banners.length || !!item.id);
  function discard() {
    setItem(original);
    setHours(original.min % 60 === 0 && original.max % 60 === 0);
    setBanners(originalBanners);
    setFormVersion(version=>version+1);
  }

  const save = async () => {
    const saved = await execute("campaign", { campaign: item, banners, revision });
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
        if (removed.length) setConfirming(true);
        else await save();
      }}
    >
      <Row className={styles.line}>
        <Heading level={2}>{item.id ? "Редактирование рассылки" : "Новая рассылка"}</Heading>
        <Button disabled={loading} onClick={()=>changed?setClosing(true):cancel()}>Закрыть</Button>
      </Row>
      <Grid columns="editor" className={styles.editorGrid}>
        <Card as="div" className={styles.form}>
          <Input label="Название" required maxLength={100} value={item.name}
            onChange={name => update({ name })} />
          <Textarea label="Текст публикации" required maxLength={4000} rows={9} value={item.text}
            onChange={text => update({ text })} />
          <MailingBanners key={formVersion} banners={banners} mode={mode} active={active}
            busy={busy || loading} onChange={setBanners} onMode={bannerMode => update({bannerMode})}
            onLoading={setLoading}/>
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
          {preview && <PreviewImage src={bannerSrc(preview)} alt="Баннер" />}
          <p>{item.text}</p>
        </Card>
      </Grid>
      {targets}
      {changed && !loading && <SaveBar onDiscard={discard}>
        <Button variant={removeBanner ? "danger" : "primary"} type="submit" disabled={!canSave}>
          Сохранить
        </Button>
      </SaveBar>}
      {closing && <ConfirmDialog title="Закрыть без сохранения?" confirmLabel="Закрыть без сохранения"
        onConfirm={async()=>{cancel();return true;}} onCancel={()=>setClosing(false)}>
        <p>Несохранённые изменения рассылки будут потеряны.</p>
      </ConfirmDialog>}
      {confirming && <ConfirmDialog
        title={"Удалить из рассылки · " + removed.length}
        confirmLabel={removeBanner && active ? "Удалить и остановить" : "Сохранить изменения"}
        onConfirm={save}
        onCancel={() => setConfirming(false)}
      >
        {removeBanner && active && <p>Рассылка «{item.name}» остановится и перейдёт в черновики.</p>}
        <p>Система удалит баннеры, которые больше не используются в других рассылках. В журнале останется текст.</p>
        {removeBanner && <p>Чтобы запустить рассылку, загрузите новый баннер и нажмите «Запустить».</p>}
      </ConfirmDialog>}
    </form>
    {dialog}
    </>
  );
}
