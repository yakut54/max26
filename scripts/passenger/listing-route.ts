const places: Record<string, string> = {
  кызыл: "Кызыл", красноярск: "Красноярск", абакан: "Абакан",
  минусинск: "Минусинск", саяногорск: "Саяногорск", туран: "Туран",
  черногорск: "Черногорск", томск: "Томск", шира: "Шира", сорск: "Сорск",
  бея: "Бея", черёмушки: "Черёмушки", емельяново: "Емельяново",
};

const aliases: Record<string, string> = {
  ширы: "шира", беи: "бея", черёмушек: "черёмушки", емельянова: "емельяново",
};
const place = "(?<![а-яё])(?:кызыл|красноярск|абакан|минусинск|саяногорск|туран|черногорск|томск|сорск)а?(?![а-яё])" +
  "|(?<![а-яё])(?:шир[аы]|бе[яи]|черёмуш(?:ки|ек)|емельянов[оа])(?![а-яё])";

function name(word: string) {
  return places[aliases[word] ?? word] ?? places[word.slice(0, -1)];
}

export function listingRoute(text: string) {
  const parts = [...text.matchAll(new RegExp(place, "gu"))];
  const stops = parts.map(part => name(part[0]));
  if (stops.length < 2 || stops[0] === stops[1]) return;
  const first = parts[0];
  const second = parts[1];
  const before = text.slice(0, first.index);
  const between = text.slice(first.index + first[0].length, second.index);
  const after = text.slice(second.index + second[0].length);
  const from = /(?:^|\s)(?:из|с)\s+(?:аэропорта\s+)?$/u.test(before);
  const driver = /увезу|заберу|еду|выезжаю|нужны пассажиры/u.test(text);
  const explicitRoute = from && (
    (/^\s+$/u.test(between) && driver) ||
    /^\s+нужны\s+пассажиры\s+(?:до|в)\s+$/u.test(between) ||
    /^\s+от\s+тц\s+планета\s+в\s+\d{1,2}:\d{2}(?:-\d{1,2}:\d{2})?\s*(?:ч\.?)?\s+до\s+$/u.test(between)
  );
  if (!from && /^\s*(?:из|с)\s+(?:аэропорта\s+)?$/u.test(between)) {
    return stops[1] + " → " + stops[0];
  }
  if (explicitRoute || /^\s*(?:в|до)\s+$/u.test(between) ||
      (/^\s*через\s+$/u.test(between) && /\s(?:в|до)\s/u.test(after)) ||
      (/^\s*❗\s*$/u.test(between) && /❗\s*в\s/u.test(after)) ||
      /^\s*в\s+\d{1,2}:\d{2}\s+до\s+$/u.test(between) ||
      (/^\s+$/u.test(between) && /пассажир/u.test(text)) ||
      (/прилет/u.test(before) && /уехать\s+в/u.test(between)) ||
      /^\s*(?:-|→|➡|⮂|↔|->)\s*$/u.test(between) ||
      (/^\s*\/\s*$/u.test(between) && /⮂|↔/u.test(after)) ||
      (/выезды из/u.test(before) && /➡/u.test(between))) {
    return stops.join(" → ");
  }
}
