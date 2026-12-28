import { useState } from "react";
import { Banner, Button, Dialog } from "../../ui/index.ts";
import { permitted, type Catalog, type ChatEdit, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import { ChatTargets } from "./ChatTargets.tsx";
import { useAdmin } from "../shared/Admin.tsx";
import { ChatForm } from "../chats/ChatForm.tsx";

export function useEditorChats(config:Catalog,item:Mailing,admin:ReturnType<typeof useAdmin>, update:(patch:Partial<Mailing>)=>void) {
  const {execute,busy}=admin;
  const [adding, setAdding] = useState(false);
  const [addedUrl, setAddedUrl] = useState("");
  const added = config.chats.find(chat => chat.url === addedUrl);
  const [revision,setRevision] = useState(config.revision);
  async function changeChat(action:"chat"|"verify"|"approve", chat:ChatEdit) {
    if(!await execute(action,{revision,chat})) return;
    setRevision(revision+1);
    if(action==="chat"){
      const url=new URL(chat.url);
      setAddedUrl(url.origin+url.pathname);
      setAdding(false);
    }
  }
  const targets=(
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
  );
  const dialog=adding && (
    <Dialog title="Добавить чат" busy={busy} onCancel={()=>setAdding(false)}>
      <p>Сначала сохраните чат. После проверки в MAX выберите его для рассылки.</p>
      <ChatForm initial={{name:"",url:"",revision,campaignIds:[]}}
        onSave={chat=>changeChat("chat",chat)} onCancel={()=>setAdding(false)}/>
      {admin.failure && <p role="alert">{admin.failure}</p>}
    </Dialog>
  );
  return {revision,targets,dialog};
}
