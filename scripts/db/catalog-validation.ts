import { destinations, type Mailing, type Catalog, type Schedule } from "../admin/admin-model.ts";
import { forever } from "../scheduler/recovery.ts";

export function validateCampaign(c: Mailing, config: Catalog) {
  if (
    !c.name?.trim() ||
    c.name.length > 100 ||
    !c.text?.trim() ||
    c.text.length > 4000
  )
    throw Error("Проверьте название и текст");
  if (
    !Number.isInteger(c.min) ||
    !Number.isInteger(c.max) ||
    c.min < 1 ||
    c.min > c.max ||
    c.max > 10080
  )
    throw Error(
      "Интервал от 1 до 10080 минут. Минимум должен быть меньше или равен максимуму.",
    );
  validateSchedule(c);
  if (
    !Array.isArray(c.targets) ||
    !Array.isArray(c.muted) ||
    new Set(c.targets).size !== c.targets.length ||
    c.targets.some((id) => !config.chats.some((chat) => chat.id === id)) ||
    c.muted.some((id) => !c.targets.includes(id))
  )
    throw Error("Проверьте список площадок");
  if (c.status === "active" && !destinations(config, c).length)
    throw Error("Выберите хотя бы один доступный чат");
}
export function validateSchedule(c: Schedule) {
  if (c.start !== undefined || c.end !== undefined) {
    // Both bounds come together: minutes from the Novosibirsk midnight. An earlier end means a time that
    // crosses midnight, and equal bounds cover the whole day.
    const start = c.start ?? NaN,
      end = c.end ?? NaN;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      start >= 1440 ||
      end < 0 ||
      end >= 1440
    )
      throw Error("Время отправок — от 00:00 до 23:59 по Новосибирску.");
  }
  // A missing bound of the lifetime is open.
  const moment = (value: number | undefined) =>
    value === undefined ||
    (Number.isInteger(value) && value >= 0 && value <= forever);
  if (
    !moment(c.startsAt) ||
    !moment(c.endsAt) ||
    (c.startsAt !== undefined &&
      c.endsAt !== undefined &&
      c.startsAt >= c.endsAt)
  )
    throw Error("Окончание действия должно быть позже начала.");
}
