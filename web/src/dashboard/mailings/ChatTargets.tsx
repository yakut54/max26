import { useState, type ReactNode } from "react";
import { dailyLabel, destinations, permitted, windowLabel, type Catalog, type Mailing } from "../../../../scripts/admin/admin-model.ts";
import { slicePage } from "../../lib/pagination.ts";
import { Badge, Button, Card, Checkbox, Pagination, Row, Select, Input } from "../../ui/index.ts";
import { normalize } from "../journal/journal.ts";
import styles from "../shared/Admin.module.css";

const pageSize = 6;
const filters = [
  { value: "all", label: "Все чаты" },
  { value: "selected", label: "Выбранные" },
  { value: "paused", label: "На паузе" },
  { value: "unavailable", label: "Недоступные" },
];

type Props = {
  config: Catalog;
  item: Mailing;
  update: (patch: Partial<Mailing>) => void;
  onAdd: () => void;
  children?: ReactNode;
};

export function ChatTargets({ config, item, update, onAdd, children }: Props) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const selected = new Set(item.targets);
  const paused = new Set(item.muted);
  const search = normalize(query);
  const matches = config.chats.filter(chat => {
    if (chat.archived || !normalize(chat.name).includes(search)) return false;
    if (filter === "selected") return selected.has(chat.id);
    if (filter === "paused") return paused.has(chat.id);
    if (filter === "unavailable") return !permitted(chat);
    return true;
  });
  const visible = slicePage(matches, page, pageSize);
  const available = matches.filter(chat => permitted(chat) && !selected.has(chat.id));
  const chosen = matches.filter(chat => selected.has(chat.id));

  function choose(ids: string[], checked: boolean) {
    for (const id of ids) {
      if (checked) selected.add(id);
      else selected.delete(id);
    }
    update({ targets: [...selected], muted: item.muted.filter(id => selected.has(id)) });
  }

  return <Card className={styles.targets} title="Чаты рассылки" actions={
    <Row>
      <Badge variant="neutral">Выбрано {selected.size}</Badge>
      <Badge variant="success">К отправке {destinations(config, item).length}</Badge>
      {paused.size > 0 && <Badge variant="warning">На паузе {paused.size}</Badge>}
      <Button onClick={onAdd}>Добавить чат</Button>
    </Row>
  }>
    {children}
    <Row className={styles.line}>
      <Input label="Поиск чата" placeholder="Название чата" clearable value={query}
        onChange={value => { setQuery(value); setPage(1); }} />
      <Select label="Показать" options={filters} value={filter}
        onChange={value => { setFilter(value); setPage(1); }} />
    </Row>
    <Row className={styles.line}>
      <small className={styles.grow}>Действия для всех найденных чатов · {matches.length}</small>
      <Button size="sm" disabled={!available.length}
        onClick={() => choose(available.map(chat => chat.id), true)}>
        Выбрать доступные · {available.length}
      </Button>
      <Button size="sm" disabled={!chosen.length}
        onClick={() => choose(chosen.map(chat => chat.id), false)}>
        Снять выбор · {chosen.length}
      </Button>
    </Row>
    <div className={styles.targetList}>
      {!matches.length && <p role="status">Чаты не найдены. Измените поиск или фильтр.</p>}
      {visible.rows.map(chat => {
        const checked = selected.has(chat.id);
        const muted = paused.has(chat.id);
        const allowed = permitted(chat);
        return <div key={chat.id} className={styles.target}>
          <Checkbox checked={checked} disabled={!checked && !allowed}
            onChange={value => choose([chat.id], value)}>
            {chat.name}
          </Checkbox>
          {chat.dailyWindow && <Badge variant="info">{windowLabel(chat.dailyWindow)} · {dailyLabel(chat.dailyWindow)}</Badge>}
          {!allowed && <Badge variant="warning">Недоступен</Badge>}
          {allowed && checked && <Button size="sm" onClick={() => update({
            muted: muted ? item.muted.filter(id => id !== chat.id) : [...item.muted, chat.id],
          })}>
            {muted ? "Возобновить здесь" : "Приостановить здесь"}
          </Button>}
        </div>;
      })}
    </div>
    {visible.pages > 1 && <Pagination compact ariaLabel="Страницы чатов" page={visible.page}
      pageSize={pageSize} total={matches.length} onChange={setPage} />}
  </Card>;
}
