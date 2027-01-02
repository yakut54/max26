import { useState } from "react";
import { Button, ConfirmDialog, Link, Row, Stack, useToast } from "../../ui/index.ts";
import type { ReviewRequest } from "../../../../scripts/admin/admin-model.ts";
import { apiFetch } from "../../auth/api.ts";
import { stamp } from "../../lib/format.ts";
import type { Report } from "../shared/report.ts";
import styles from "../Dashboard.module.css";

export function MailingReview({report,online,pending}:{report:Report;online:boolean;pending?:string}) {
  const [busy,setBusy]=useState<string>();
  const [choice,setChoice]=useState<ReviewRequest>();
  const notify=useToast();
  const ids=new Set(Object.keys(report.reviews??{}));
  if(pending) ids.add(pending);
  async function review(request:ReviewRequest) {
    setBusy(request.chatId);
    try {
      const response=await apiFetch("/admin",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"mailingReview",review:request}),signal:AbortSignal.timeout(15000),
      });
      const result=await response.json();
      if(!response.ok||!result.ok) throw Error(result.error??"Сверка недоступна.");
      notify(request.choice==="check"?"Сверка запущена.":"Решение передано планировщику.");
      setChoice(undefined);
      return true;
    }catch(error){
      notify(error instanceof Error?error.message:"Сверка недоступна.","danger");
      return false;
    }finally{setBusy(undefined);}
  }
  return <>{[...ids].map(id=>{
    const item=report.reviews?.[id];
    const campaign=item?.campaign??report.dual?.pending;
    const at=item?.at??(campaign?report.queues?.[campaign]?.checks[id]?.at:undefined);
    const chat=report.chats.find(chat=>chat.id===id);
    const disabled=!online||!!busy||report.pauseAll||!campaign||at===undefined;
    const attempt={chatId:id,campaign:campaign??0,at:at??0};
    const title="Рассылка "+campaign+" · "+(chat?.name??id);
    const published=choice?.choice==="published";
    return <div className={styles.alert} key={id} id={"review-"+id} tabIndex={-1}>
      <Stack>
        <b>Автоматическая сверка · {title}</b>
        <span role="status">
          {at && stamp(at)+" · Новосибирск. "}
          {item?.reason ?? "Планировщик проверяет историю MAX."}
          {item?.nextAt && " Следующая проверка · "+stamp(item.nextAt)+" · Новосибирск."}
        </span>
        <span>Повторная отправка в этот чат заблокирована. Остальные чаты работают по расписанию.</span>
        <Row>
          <Link href={"https://web.max.ru"+id} target="_blank" rel="noreferrer">Открыть чат</Link>
          <Button loading={busy===id} disabled={disabled}
            onClick={()=>review({...attempt,choice:"check"})}>Проверить сейчас</Button>
        </Row>
        {item?.reason && <span>Если вы уже проверили чат, укажите результат вручную.</span>}
        <Row>
          <Button variant="primary" disabled={disabled} onClick={()=>setChoice({...attempt,choice:"published"})}>
            Пост опубликован
          </Button>
          <Button disabled={disabled} onClick={()=>setChoice({...attempt,choice:"absent"})}>Поста нет</Button>
        </Row>
        {choice?.chatId===id && <ConfirmDialog title={published?"Пост опубликован?":"Поста нет в чате?"}
          confirmLabel={published?"Подтвердить публикацию":"Вернуть чат в очередь"}
          confirmVariant={published?"success":"danger"} onCancel={()=>setChoice(undefined)} onConfirm={()=>review(choice)}>
          <p>{title} · {stamp(choice.at)} · Новосибирск</p>
          <p>{published?"Планировщик запишет отправку и начнёт отсчёт чужих сообщений заново.":
            "Планировщик вернёт чат в очередь. При следующем обходе он снова проверит условия отправки."}</p>
        </ConfirmDialog>}
      </Stack>
    </div>;
  })}</>;
}
