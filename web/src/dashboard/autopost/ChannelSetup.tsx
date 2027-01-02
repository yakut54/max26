import { useState } from "react";
import type { Catalog } from "../../../../scripts/admin/admin-model.ts";
import { Button, Card, Input, Stack } from "../../ui/index.ts";
import { useAdmin } from "../shared/Admin.tsx";

export function ChannelSetup({ config, online }: { config: Catalog; online: boolean }) {
  const [url, setUrl] = useState("");
  const admin = useAdmin(config);
  return <Card title="Канал для автопостинга">
    <Stack>
      <Input label="Ссылка на канал MAX" value={url} onChange={setUrl} inputMode="url"
        hint="Откройте канал в web.max.ru и скопируйте адрес. Сервис проверит, доступна ли публикация." />
      <Button variant="primary" loading={admin.busy} disabled={!online || !url.trim()}
        onClick={() => admin.execute("autopostTarget", { url: url.trim() }, "Канал подключён")}>
        Проверить и подключить
      </Button>
    </Stack>
  </Card>;
}
