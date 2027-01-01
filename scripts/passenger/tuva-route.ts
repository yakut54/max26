const cities = {
  кызыл: "Кызыл",
  абакан: "Абакан",
  красноярск: "Красноярск",
  минусинск: "Минусинск",
  черногорск: "Черногорск",
  туран: "Туран",
  саяногорск: "Саяногорск",
  томск: "Томск",
};

const city = Object.keys(cities).join("|");
const from = new RegExp("(?<![а-яё])(" + city + ")\\s*(?:дан|ден|тан|тен)(?![а-яё])", "giu");
const to = new RegExp("(?<![а-яё])(" + city + ")\\s*(?:че|же|ча|жа)(?![а-яё])", "giu");
const markers = /[ңөү]|(?<![а-яё])(?:бар|кижи|кижини|чоруп|чоруй|чоруур|биле|келир|бээр|чедир|демир|кээр|машинам|шупту|бүгүн|даарта|орун|хүн|баар)(?![а-яё])|\d+\s*(?:ке|ге|ка|га)(?![а-яё])/iu;

export function tuvaRoute(text: string) {
  return text.replace(from, (_, word: string) => "из " + cities[word.toLowerCase() as keyof typeof cities] + "а")
    .replace(to, (_, word: string) => "в " + cities[word.toLowerCase() as keyof typeof cities]);
}

export function needsTranslation(text: string) {
  return markers.test(text) || tuvaRoute(text) !== text;
}

export function localTranslation(text: string): string | undefined {
  const route = tuvaRoute(text);
  const dated = route.match(/^(.+?)[.!]?\s+((?:завтра|сегодня)\s+в\s+\d{1,2}[:.]\d{2}[.!]?)$/iu);
  if (dated) {
    const translated = localTranslation(dated[1]);
    if (translated) return translated + " " + dated[2];
  }
  const parts = route.match(/^(из [а-яё]+ в [а-яё]+)(\s+(?:(?:сегодня|завтра)\s+)?(?:в\s+)?\d{1,2}[:.]\d{2}|\s+(?:сегодня|завтра))?\s+([1-8])\s*(?:пассажир(?:а|ов)?|кижи)\s+бар(?:\s+(\d{3,5})\s*(?:ке|ге|ка|га|р(?:уб(?:лей)?)?\.?|₽))?[.!]?$/iu);
  if (!parts) return;
  const [, path, time = "", count, price] = parts;
  const people = count === "1" ? "пассажир" : Number(count) < 5 ? "пассажира" : "пассажиров";
  const verb = count === "1" ? "едет" : "едут";
  return "И" + path.slice(1) + time + " " + verb + " " + count + " " + people + (price ? " за " + price + " ₽" : "") + ".";
}
