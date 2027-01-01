import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Catalog } from "../../../../scripts/admin/admin-model.ts";
import { apiFetch } from "../../auth/api.ts";
import styles from "./Admin.module.css";
import { useToast } from "../../ui/feedback/Toast.tsx";

type Command = (action: string, values: object, successMessage?:string) => Promise<boolean>;

export function useAdmin(config: Catalog) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const notify = useToast();
  const [preview,setPreview]=useState<{kind:import("../../../../scripts/autopost/autopost-model.ts").Kind;source:string;text:string;photoCount:number}>();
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
      const response = await apiFetch("/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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

export type ArchiveProps = { archive:boolean; onArchiveChange:()=>void };
