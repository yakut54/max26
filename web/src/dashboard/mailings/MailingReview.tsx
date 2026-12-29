import { useState } from "react";
import { Button, Link, Row, Stack, useToast } from "../../ui/index.ts";
import { stamp } from "../../lib/format.ts";
import type { Report } from "../shared/report.ts";
import styles from "../Dashboard.module.css";

export function MailingReview({report,online,pending}:{report:Report;online:boolean;pending?:string}) {
  const [busy,setBusy]=useState<string>();
  const notify=useToast();
  const ids=new Set(Object.keys(report.reviews??{}));
  if(pending) ids.add(pending);
  async function review(id:string) {
    setBusy(id);
    try {
      const response=await fetch("/admin",{
        method:"POST",headers:{"Content-Type":"application/json","X-Max26-Control":"1"},
        body:JSON.stringify({action:"mailingReview",chat:{id}}),signal:AbortSignal.timeout(15000),
      });
      const result=await response.json();
      if(!response.ok||!result.ok) throw Error(result.error??"Сверка недоступна.");
      notify("Сверка запущена. Проверьте результат в журнале.");
    }catch(error){
      notify(error instanceof Error?error.message:"Сверка недоступна.","danger");
    }finally{setBusy(undefined);}
  }
  return <>{[...ids].map(id=>{
    const item=report.reviews?.[id];
    const campaign=item?.campaign??report.dual?.pending;
    const at=item?.at??(campaign?report.queues?.[campaign]?.checks[id]?.at:undefined);
    const chat=report.chats.find(chat=>chat.id===id);
    return <div className={styles.alert} key={id}>
      <Stack>
        <b>Нужна сверка · Рассылка {campaign} · {chat?.name??id}</b>
        <span>{at && stamp(at)+" · Новосибирск. "}MAX не подтвердил отправку. Планировщик проверит историю чата без повторной отправки.</span>
        <Row>
          <Button variant="primary" loading={busy===id} disabled={!online||!!busy||report.pauseAll}
            onClick={()=>review(id)}>Сверить в MAX</Button>
          <Link href={"https://web.max.ru"+id} target="_blank" rel="noreferrer">Открыть чат</Link>
        </Row>
      </Stack>
    </div>;
  })}</>;
}
