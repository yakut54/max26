export const readOnlySources = [
  { name: "Работа в Абакане", chatId: "/-74305478933192" },
  {
    name: "Работа | Подработка | Халтурка (Иланский)",
    chatId: "/-78099187506459",
    catalogUrl: "https://maxchatik.ru/chat/rabota-podrabotka-halturka-ilanskiy",
  },
  {
    name: "Работа в Красноярске",
    chatId: "/-71204461169364",
    catalogUrl: "https://maxchatik.ru/chat/rabota-v-krasnoyarske-71204461169364",
  },
  {
    name: "Подработка в Железногорске!",
    chatId: "/-71494251747938",
    catalogUrl: "https://maxchatik.ru/chat/podrabotka-v-zheleznogorske",
  },
] as const;

function normalizeName(name: string) {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

export function assertWritableChat(name: string, chatId?: string, activeId?: string) {
  const blocked = readOnlySources.some(source =>
    normalizeName(source.name) === normalizeName(name) ||
    ("chatId" in source && (source.chatId === chatId || source.chatId === activeId))
  );
  if (blocked) throw Error("READ_ONLY: " + name);
}
