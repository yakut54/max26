import { Badge } from "../../ui/index.ts";
import { kindLabels, type AutoEntry } from "../../../../scripts/autopost/autopost-model.ts";

const reasons = {
  listing: "Подходящих объявлений не нашлось.",
  image: "Доступных картинок не осталось.",
  link: "Доступных перепостов не осталось.",
};

export function replacement(entry:AutoEntry) {
  const plan = entry.plannedKind;
  if (!plan || plan === entry.kind || !(plan in reasons)) return;
  const reason = reasons[plan as keyof typeof reasons];
  const description = "Замена. Отправлено · " + kindLabels[entry.kind] + ". " + reason;
  return {
    description,
    badge: <span title={description}><Badge size="sm" variant="warning">Замена</Badge></span>,
  };
}
