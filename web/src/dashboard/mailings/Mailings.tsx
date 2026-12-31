import { bannerVersions, dailyBannerVersion } from "../../../../scripts/admin/banners.ts";
import { useState } from "react";
import { Badge, Button, Card, ConfirmDialog, Disclosure, Heading, PreviewImage, Row } from "../../ui/index.ts";
import { defaultWindow, destinations, minutesLabel, scheduleLabel, scheduleState, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import styles from "../shared/Admin.module.css";
import { useMailingControl } from "../shared/hooks.ts";
import { PublicationControl, PublicationStartDialog } from "../shared/PublicationCard.tsx";
import { publicationNotice } from "../shared/control.ts";
import type { Report } from "../shared/report.ts";
import { useAdmin, Panel, type ArchiveProps } from "../shared/Admin.tsx";
import { Editor } from "./MailingEditor.tsx";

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
              const banners = bannerVersions(item);
              const version = item.bannerMode === "daily" ? dailyBannerVersion(item,props.now)
                : banners.find(value => value === props.report.dual?.versions[item.id]) ?? item.version;
              const paused=!!props.report.pauses?.[item.id] || props.report.queues?.[item.id]?.pausedAt!=null;
              const expired = item.status === "active" && scheduleState(item, props.now).reason === "expired";
              return (
                <Card as="article" key={item.id} className={styles.item}>
                  <Row className={styles.line}>
                    {item.version && <PreviewImage src={"/banner/" + version} alt={item.name} />}
                    <div className={styles.grow}>
                      <Heading level={3}>{item.name}</Heading>
                      {banners.length > 1 && <small>Баннеров · {banners.length} · {item.bannerMode==="daily" ? "Смена раз в сутки" : "Случайный выбор"}</small>}
                      {!item.version && <Badge variant="warning">Добавьте баннер</Badge>}
                      <span>
                        {minutesLabel(item)} между отправками · {scheduleLabel(item)} ·{" "}
                        {ready} из {item.targets.length} чатов
                      </span>
                    </div>
                    <Badge
                      variant={item.status === "active" && !expired ? (paused ? "warning" : "success") : "neutral"}
                    >
                      {expired ? "Срок истёк" : item.status==="active" && paused ? "На паузе" : statuses[item.status]}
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
                        {item.status==="active" && !expired && <MailingActions {...props} item={item}/>}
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
            {removing.version && <p>Система удалит баннеры, которые больше не используются. В журнале останется текст.</p>}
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
