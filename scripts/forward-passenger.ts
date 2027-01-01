import { ensureSchema } from "./db/migrate.ts";
import { chromium } from "playwright";
import { catalog, db } from "./db/catalog.ts";
import { currentWorkspace } from "./db/workspace.ts";
import { confirmMessage, prepareMessage } from "./max/max-editor.ts";
import { getImages, normalizeLineBreaks, readMessages } from "./max/max-messages.ts";
import { waitForContent } from "./max/max-ready.ts";
import { waitForMedia } from "./max/message-media.ts";
import { openChat } from "./max/max-tabs.ts";
import { dateLabel } from "./admin/admin-model.ts";
import { autoHistory } from "./autopost/autopost-store.ts";
import { pauseRequested } from "./pause.ts";
import { loadAgentPrompt } from "./agent-prompt.ts";
import { fingerprint, defaultMessageLimit, parseTrip, selectTrip, type Trip } from "./passenger/passenger.ts";
import { formatTime } from "./scheduler/scheduler.ts";
import { LoadingTimeout, waitForDom } from "./max/dom-events.ts";

const sourceId = process.argv.find((arg) => arg.startsWith("--source="))?.slice(9)
  ?? "/-70946073315842";
const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.slice(8)
  ?? defaultMessageLimit);

async function run() {
  const workspace = currentWorkspace();
  const started = performance.now();
  const elapsed = () =>
    ((performance.now() - started) / 1000).toFixed(1) + " с";
  if (!loadAgentPrompt()) throw Error("Промпт пуст.");
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw Error("Укажите положительное целое число сообщений в --limit.");
  const settings = await catalog();
  const source = settings?.chats.find((chat) => chat.id === sourceId);
  if (!settings || !source || source.disabled || source.archived)
    throw Error("Источник не найден, отключён или находится в архиве.");
  const recipient = dateLabel(Date.now()) === "27.12.2026" ? {id:"/-82893618713150",name:"ИнфоКанал"} : {id:"/577002098",name:"Дмитрий"};
  if (!recipient) throw Error("Получатель не настроен.");
  if(process.argv.includes("--send") && (settings.autopost?.status==="active" || await pauseRequested("all")))
    throw Error("Проверьте общую паузу и состояние автопостинга.");
  const scope = [workspace, recipient.id, source.id];
  await ensureSchema(db);
  const client = await db.connect();
  const lock = [workspace, recipient.id].join(":");
  try {
    const result = await client.query(
      "SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS locked",
      [lock],
    );
    if (!result.rows[0].locked) throw Error("Пересылка уже выполняется.");
    const records = await client.query(
      "SELECT trip,state,message_text FROM max26_forward WHERE workspace=$1 AND recipient=$2 AND (state='pending' OR created_at >= now() - interval '48 hours')",
      [workspace, recipient.id],
    );
    if (records.rows.some((r) => r.state === "pending"))
      throw Error("Предыдущая пересылка требует сверки.");
    const browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
    const context = browser.contexts()[0];
    try {
      const page = await openChat(context, source, settings.account);
      await waitForContent(page.getByRole("main"), "source");
      let messages = await readMessages(page, true, limit);
      console.log("Источник готов", elapsed());
      const known: Trip[] = records.rows.map(r => ({...r.trip, fingerprint: fingerprint(r.message_text)}));
      const sentTexts = new Set(records.rows.map((r) => normalizeLineBreaks(r.message_text)));
      if(settings.autopost && recipient.id===settings.autopost.target.id){
        for(const entry of await autoHistory(settings.autopost)){
          if(entry.state==="pending") throw Error("Сначала сверьте последнюю публикацию в инфоканале.");
          if(entry.state==="confirmed"&&entry.trip) known.push({...entry.trip, fingerprint: fingerprint(entry.content)});
        }
      }
      const withImage = process.argv.includes("--image");
      let trip = selectTrip(
        messages.filter((m) => !sentTexts.has(m.text)),
        known,
        Date.now(),
        withImage,
        limit,
      );
      if (!trip && process.argv.includes("--wait")) {
        const deadline = performance.now() + 55000;
        while (!trip && performance.now() < deadline) {
          const previous = messages.at(-1)?.key;
          try {
            messages = await waitForDom(page.getByRole("main"), async () => {
              if (new URL(page.url()).pathname !== source.id) throw Error("Открыт другой чат.");
              const updated = await readMessages(page, true, limit);
              if (updated.length && updated.at(-1)?.key !== previous) return updated;
            }, { timeout: Math.max(1, deadline - performance.now()) });
          } catch (error) {
            if (error instanceof LoadingTimeout) break;
            throw error;
          }
          trip = selectTrip(
            messages.filter((m) => !sentTexts.has(m.text)),
            known,
            Date.now(),
            withImage,
            limit,
          );
        }
      }
      if (!trip)
        return console.log(
          "За последние " +
            limit +
            " сообщений новых подходящих заявок нет.",
        );
      console.log(
        trip.route,
        formatTime(trip.start),
        "—",
        formatTime(trip.end),
      );
      const message = messages.find((m) => m.key === trip!.key)!;
      console.log(
        "Изображений",
        message.images?.length ?? 0,
        "Эмодзи",
        message.text.match(/\p{Extended_Pictographic}/gu)?.length ?? 0,
      );
      if (!process.argv.includes("--send"))
        return console.log("Проверка без пересылки.");
      const inbox = await openChat(context, recipient, undefined, true);
      const channel=recipient.id===settings.autopost?.target.id;
      const previous = await readMessages(inbox, channel?"channel":false, limit);
      for (const message of previous) {
        const sent = parseTrip(message, Date.now());
        if (sent) known.push(sent);
      }
      if (
        previous.some((m) => fingerprint(m.text) === trip!.fingerprint) ||
        selectTrip([message], known, Date.now(), withImage)?.key !== trip.key
      )
        return console.log(
          "В переписке уже есть эта поездка. Повтор пропущен.",
        );
      const media = await waitForMedia(page, message.key, 1500);
      if (media.state !== "ready" || (withImage && !media.images.length))
        throw Error("Проверьте вложения исходного объявления.");
      message.images = media.images;
      const images = await getImages(page, message);
      const send = await prepareMessage(inbox, message, images, recipient);
      if (Date.now() >= trip.start) throw Error("Время выезда уже наступило.");
      const args = [...scope, trip.key];
      const reserved=await client.query(
        "INSERT INTO max26_forward(workspace,recipient,source_chat,source_key,fingerprint,trip,state,message_text) VALUES($1,$2,$3,$4,$5,$6,'pending',$7) ON CONFLICT DO NOTHING",
        [...args, trip.fingerprint, trip, message.text],
      );
      if(!reserved.rowCount) throw Error("Сообщение уже есть в журнале.");
      const sentAt=Date.now();
      await send.click();
      console.log("Отправлено", elapsed());
      const oldKeys = new Set(previous.map((m) => m.key));
      const confirmed = await confirmMessage(inbox, recipient.id, message, oldKeys,channel?sentAt:undefined);
      await client.query(
        "UPDATE max26_forward SET state='confirmed' WHERE workspace=$1 AND recipient=$2 AND source_chat=$3 AND source_key=$4",
        args,
      );
      console.log("Пересылка подтверждена.", recipient.name, confirmed, elapsed());
    } finally {
      await browser.close();
    }
  } finally {
    await client
      .query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [lock])
      .catch(() => {});
    client.release();
  }
}

if (import.meta.main) {
  try {
    await run();
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message.split("\n").slice(0, 3).join("\n")
        : "Ошибка пересылки.",
    );
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
