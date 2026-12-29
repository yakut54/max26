import { useState } from "react";
import { Banner, Button, Checkbox, Heading, Input, Row, Select } from "../../ui/index.ts";
import { windowLabel, type ChatEdit, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import styles from "../shared/Admin.module.css";
import { TimeWindowFields } from "../shared/ScheduleFields.tsx";

export type ChatDraft = ChatEdit & { revision:number; campaignIds:number[] };

export function ChatForm({ initial, active, onSave, onCancel }: {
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
      <Select label="Лимит за 24 часа" value={edit.dailyWindow.perCampaign?"campaign":"chat"}
        options={[
          {value:"chat",label:"Один пост на все рассылки"},
          {value:"campaign",label:"Один пост на каждую рассылку"},
        ]}
        onChange={value=>setEdit({...edit,dailyWindow:{...edit.dailyWindow!,perCampaign:value==="campaign"}})} />
      <small>Время по Новосибирску · UTC+7. Лимит действует с момента отправки.</small>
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
