import { useState } from "react";
import { Input, Select } from "../../ui/index.ts";
import { needsReview } from "../shared/control.ts";
import { normalize } from "../journal/journal.ts";
import styles from "../Dashboard.module.css";
import { ChatPages } from "./ChatPages.tsx";
import { pageUrl } from "../navigation.ts";
import { targetIds, checkFor } from "../shared/campaigns.ts";
import type { PageProps } from "../Dashboard.tsx";
import { ChatRow, review } from "./ChatRow.tsx";

export function ChatMonitor({report,campaigns,showAuto,navigate}:PageProps) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const chats =
    report.chats.filter((chat) => {
      if (report.config?.chats.find((c) => c.id === chat.id)?.archived)
        return false;
      const checks = campaigns
        .filter((id) => targetIds(report, id).includes(chat.id))
        .map((id) => checkFor(report, chat, id));
      if (!normalize(chat.name).includes(normalize(query))) return false;
      if (filter === "review")
        return (
          !!report.reviews?.[chat.id] || (needsReview(report) && chat.id === report.pending) ||
          checks.some(review)
        );
      if (filter === "ready" && report.reviews?.[chat.id]) return false;
      if (filter === "ready")
        return (
          checks.some((check) => check?.reason === "ready") &&
          (chat.shared ?? 10) >= 10
        );
      return true;
    }) ?? [];
  return (
  <>
    <div className={styles.tools}>
      <Input
        type="search"
        aria-label="Найти чат"
        placeholder="Найти чат"
        value={query}
        onChange={setQuery}
        clearable
      />
      <Select
        aria-label="Состояние"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "", label: "Все чаты" },
          ...(showAuto
            ? [
                {
                  value: report.config!.autopost!.target.id,
                  label: report.config!.autopost!.target.name,
                },
              ]
            : []),
          { value: "ready", label: "Готовы к отправке" },
          { value: "review", label: "Нужна проверка" },
        ]}
      />
    </div>
    <ChatPages key={JSON.stringify([query,filter])} items={chats} pageSize={8}>
      {rows => <section
      className={styles.list}
      aria-label="Чаты"
      style={{ "--count": campaigns.length } as React.CSSProperties}
    >
      <div className={styles.columns}>
        <b>Чат</b>
        <b>После нашего поста</b>
        {campaigns.map((id) => (
          <b key={id}>Рассылка {id}</b>
        ))}
      </div>
      {rows.map((chat) => (
        <ChatRow
          key={chat.id}
          chat={chat}
          report={report}
          open={() => navigate(pageUrl("Журнал",{chatId:chat.id}))}
        />
      ))}
      {!chats.length && <p>Чатов с такими условиями нет.</p>}
      </section>}
    </ChatPages>
  </>
  );
}
