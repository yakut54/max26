import { listingPhone, parseListing, publishableListing } from "./listing.ts";
import { fingerprint, formatListing, type Message } from "./passenger.ts";
import { localTranslation, needsTranslation, tuvaRoute } from "./tuva-route.ts";
import { translateWithAgent, type Translate, type Translation } from "./translation-agent.ts";

const phones = new RegExp(listingPhone, "gu");
const phoneTag = /\[TEL(\d+)\]/gu;
const driver = /увезу|выезжаю|заберу|нужны пассажиры|свободн[а-я]* мест|места есть|возьму|ищу пассажир/iu;
const passenger = /ед(?:ет|ут) \d+ (?:пассажир|человек)|нужн[оы] .*мест|ищу (?:машину|водителя)|надо уехать|кто .*едет|есть \d+ пассажир/iu;

function sameDetails(source: string, output: string) {
  const tokens = (text: string) => text.toLowerCase().match(/\[tel\d+\]|\d+(?:[.:/-]\d+)*|\n|сегодня|завтра|послезавтра|утром|вечером|ночью|днём|\p{Extended_Pictographic}\uFE0F?/gu) ?? [];
  const expected = tokens(source);
  const actual = tokens(output);
  return expected.length === actual.length && expected.every((value, i) => value === actual[i]);
}

function validRole(source: string, result: Translation) {
  const { role, text } = result;
  if (role === "unknown" || !text || needsTranslation(text)) return false;
  if (/(?:пассажир(?:а|ов)?|кижи)\s+бар/iu.test(source) && role !== "passenger") return false;
  if (/\d+\s*(?:ке|ге|ка|га|р(?:уб)?|₽)(?![а-яё])/iu.test(source) && !/₽|руб|цен[аы]|стоимость/iu.test(text)) return false;
  if (driver.test(source) && role !== "driver") return false;
  if (passenger.test(source) && role !== "passenger") return false;
  if (role === "driver") return driver.test(text) && !passenger.test(text);
  if (role === "passenger") return passenger.test(text) && !driver.test(text) && !/едет [2-9]|едут 1 (?:пассажир|человек)/iu.test(text);
  return /груз|посылк|доставк/iu.test(text) && !driver.test(text) && !passenger.test(text);
}

export async function translateListing(
  message: Message,
  now: number,
  reject: (reason: string) => void,
  translate: Translate = translateWithAgent,
) {
  const original = message.text;
  if (!needsTranslation(original)) {
    const trip = publishableListing(message, now, reject);
    return trip && { trip, text: formatListing(original) };
  }
  const fail = (reason: string) => { reject(reason); return undefined; };
  const contacts: string[] = [];
  const masked = original.replace(phones, phone => "[TEL" + (contacts.push(phone) - 1) + "]");
  if (!contacts.length) return fail("Нет телефона в тексте");
  if (/\[TEL\d+\]/iu.test(original) || /(?:\d[ \t()+-]*){7,}|https?:|подпишитесь|рекламный баннер/iu.test(masked))
    return fail("Нельзя безопасно перевести объявление");

  const prefix = masked.match(/^(?:\p{Extended_Pictographic}\uFE0F?\s*)+/u)?.[0] ?? "";
  const body = masked.slice(prefix.length).replace(/(?:\s*(?:тел\.?\s*:?\s*)?\[TEL\d+\])+\s*$/iu, "");
  const route = tuvaRoute(body);
  const before = parseListing(message, now);
  const expected = before ?? parseListing({ ...message, text: route + " пассажир" }, now);
  if (!expected) return fail("Не удалось подтвердить маршрут или время выезда");
  let output = localTranslation(body);
  if (!output && route !== body && !needsTranslation(route)) {
    if (!driver.test(route) && !passenger.test(route)) return fail("Неясно, кто ищет поездку");
    output = route.replace(/^из /u, "Из ");
  }
  if (!output) {
    let result: Translation | undefined;
    try {
      result = await translate(route);
    } catch (error) {
      const code = error instanceof Error && /^ProxyAPI HTTP \d{3}$/.test(error.message) ? error.message : "Ошибка ProxyAPI";
      return fail(code);
    }
    if (!result) return fail("Перевод недоступен");
    if (!validRole(body, result)) return fail("Неясный смысл перевода");
    output = result.text;
  }
  if (!sameDetails(body, output)) return fail("При переводе изменились данные объявления");
  output = prefix + output + masked.slice(prefix.length + body.length);
  const text = output.replace(phoneTag, (_, index: string) => contacts[Number(index)])
    .replace(/^([^а-яё]*)([а-яё])/iu, (_, prefix: string, letter: string) => prefix + letter.toUpperCase());
  const trip = publishableListing({ ...message, text }, now, reject);
  if (!trip) return;
  if (expected.route !== trip.route) return fail("При переводе изменился маршрут");
  if (expected.start !== trip.start || expected.end !== trip.end)
    return fail("При переводе изменилось время выезда");
  return { text, trip: { ...trip, fingerprint: fingerprint(original), originalText: original } };
}
