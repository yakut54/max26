const places: Record<string, string> = {
  кызыл: "Кызыл", красноярск: "Красноярск", абакан: "Абакан",
  минусинск: "Минусинск", саяногорск: "Саяногорск", туран: "Туран",
  черногорск: "Черногорск", томск: "Томск", шира: "Шира",
  бея: "Бея", черёмушки: "Черёмушки", емельяново: "Емельяново",
};

const aliases: Record<string, string> = {
  ширы: "шира", беи: "бея", черёмушек: "черёмушки", емельянова: "емельяново",
};
const place = "(?<![а-яё])(?:кызыл|красноярск|абакан|минусинск|саяногорск|туран|черногорск|томск)а?(?![а-яё])" +
  "|(?<![а-яё])(?:шир[аы]|бе[яи]|черёмуш(?:ки|ек)|емельянов[оа])(?![а-яё])";

function name(word: string) {
  return places[aliases[word] ?? word] ?? places[word.slice(0, -1)];
}

export function listingRoute(text: string) {
  const parts = [...text.matchAll(new RegExp(place, "gu"))];
  const stops = parts.map(part => name(part[0]));
  if (!parts.length) return;
  if (new Set(stops).size === 1) {
    if (/пассажир|попутчик/u.test(text)) return stops[0];
    return;
  }
  const first = parts[0];
  const second = parts[1];
  const before = text.slice(0, first.index);
  const between = text.slice(first.index + first[0].length, second.index);
  const after = text.slice(second.index + second[0].length);
  if (/^\s*(?:из|с)\s+(?:аэропорта\s+)?$/u.test(between)) {
    return stops[1] + " → " + stops[0];
  }
  if (/^\s*(?:в|до)\s+$/u.test(between) ||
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
