import { Badge } from "../../ui/index.ts";
import { kindLabels, type AutoEntry, type Kind } from "../../../../scripts/autopost/autopost-model.ts";
import styles from "./Autopost.module.css";

const reasons = {
  listing: "Подходящих объявлений не нашлось.",
  image: "Доступных картинок не осталось.",
  link: "Доступных перепостов не осталось.",
};

export function PublicationResult({entry,kind}:{entry:AutoEntry;kind:Kind}) {
  const plan = entry.plannedKind;
  const replaced = plan && plan !== entry.kind && plan in reasons;
  if (!replaced && entry.kind === kind) return null;
  return <div className={styles.actual}>
    {replaced && <Badge size="sm" variant="warning">Замена</Badge>}
    <b>Отправлено · {kindLabels[entry.kind]}</b>
    {plan && plan !== kind && <small>При отправке в плане было «{kindLabels[plan]}».</small>}
    {replaced && <small>{reasons[plan as Kind]}</small>}
  </div>;
}
