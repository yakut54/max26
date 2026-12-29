import { useState } from "react";
import { Badge, Button, Card, Disclosure, Heading, Input, Link, Row } from "../../ui/index.ts";
import { dailyLabel, dailyLimit, permitted, windowLabel, type Catalog } from "../../../../scripts/admin/admin-model.ts";
import { stamp } from "../../lib/format.ts";
import styles from "../shared/Admin.module.css";
import { ChatPages } from "./ChatPages.tsx";
import { useAdmin, Panel, type ArchiveProps } from "../shared/Admin.tsx";
import { type ChatDraft, ChatForm } from "./ChatForm.tsx";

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
              {chat.dailyWindow && <Badge variant="info">{windowLabel(chat.dailyWindow)} · {dailyLabel(chat.dailyWindow)}</Badge>}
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
              {chat.dailyWindow ? <p>{dailyLabel(chat.dailyWindow)}.</p> :
                dailyLimit(check) && <p>Один пост за 24 часа на все рассылки.</p>}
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
