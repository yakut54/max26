import type { Destination, Verification } from "../admin/admin-model.ts";
import { prohibitsLinks } from "./pinned-rules.ts";

export function maxUrl(input: string) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !(
      (url.hostname === "web.max.ru" && /^\/-\d+$/.test(url.pathname)) ||
      (url.hostname === "max.ru" && /^\/(join\/)?[\w-]+\/?$/.test(url.pathname))
    )
  )
    throw Error("Нужна ссылка max.ru или web.max.ru на чат");
  return url.origin + url.pathname;
}

export const conditional =
  /согласова|с разрешения|только через|(?<!бес)платн(?:о|ая|ые)|взаимно|только админ|раз(?:а)?\s+в\s+(?:день|сутки)/i;
export function rulesFor(
  description: string,
  pins: string[],
  incomplete: boolean,
) {
  const text = [description, ...pins].join("\n");
  const fragments = text.toLowerCase().split(/[.!?;\n]+/u);
  const ban = fragments.some(
    (line) =>
      /реклам|самопиар|пиар/u.test(line) &&
      /запрещ|нельзя|под запретом|без реклам|не разреш|удаля|бан за/u.test(
        line,
      ) &&
      !/не запрещ/u.test(line),
  );
  const blocked = ban || prohibitsLinks(text);
  const allowAds = /реклам[ауые]?\s+разреш|разрешена реклама/iu.test(text);
  const allowLinks = /ссылки\s+разреш|разрешены ссылки/iu.test(text);
  if (blocked) return "restricted";
  if (conditional.test(text)) return "review";
  return !incomplete && allowAds && allowLinks ? "ready" : "review";
}

export function approvedAfterCheck(chat: Destination, check: Verification) {
  if (check.status === "ready") return true;
  if (check.status !== "review") return false;
  if (chat.manuallyApproved) {
    const text = [check.description, ...check.pins].join("\n");
    return !conditional.test(text) || sameRules(chat.check, check);
  }
  if (!chat.approved) return false;
  if (chat.check.status === "existing") {
    return (
      !check.incomplete &&
      !conditional.test([check.description, ...check.pins].join("\n"))
    );
  }
  return sameRules(chat.check, check);
}

const localDate = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Novosibirsk",
});
export function needsDailyCheck(check: Verification, now: number) {
  return !check.at || localDate.format(check.at) !== localDate.format(now);
}

export function applyVerification(chat: Destination, check: Verification) {
  chat.approved = approvedAfterCheck(chat, check);
  if (
    check.status === "restricted" ||
    (check.status === "review" && !chat.approved)
  )
    chat.manuallyApproved = false;
  chat.check = check;
}

export function sameRules(
  a: Verification,
  b: Pick<Verification, "description" | "pins" | "incomplete">,
) {
  const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
  return (
    normalize(a.description) === normalize(b.description) &&
    a.incomplete === b.incomplete &&
    JSON.stringify(a.pins.map(normalize).sort()) ===
      JSON.stringify(b.pins.map(normalize).sort())
  );
}
