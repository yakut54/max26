export type LogEvent = {
  scope: "mailing" | "auto" | "system";
  level: "info" | "warning" | "error";
  stage: string;
  message: string;
  detail?: string;
  campaign?: number;
  chatId?: string;
  chatName?: string;
};
export type LogRow = LogEvent & { id: string; at: number };
export type LogPage = { rows: LogRow[]; total: number; page: number };
export type LogFilter = {
  scope: string;
  level: string;
  query: string;
  date?: number;
  page: number;
};
export const logPageSize = 25;

export const scopeLabels = { mailing:"Рассылки", auto:"Автопостинг", system:"Система" };
export const levelLabels = { info:"Информация", warning:"Предупреждение", error:"Ошибка" };

export const checkLabels:Record<string,string> = {
  material_unavailable:"Баннер недоступен",
  daily_limit:"Достигнут суточный лимит чата",
  daily_campaign_limit:"Эта рассылка уже отправила пост в чат за последние 24 часа",
  daily_window:"Вне времени отправки в чат",
  wrong_chat:"MAX открыл другой чат",
  access_unknown:"Не удалось проверить доступ",
  incomplete:"История неполная",
  feed_changed:"Последнее сообщение изменилось",
  newer_publication:"Обнаружена более новая публикация. Нужна сверка",
  review_absent:"Пользователь подтвердил отсутствие публикации",
  draft:"В редакторе есть черновик",
  pinned_links:"В закрепе есть ограничение на ссылки",
  editor:"Редактор недоступен",
  previous:"Найдена предыдущая публикация",
  confirmed:"Отправка подтверждена",
  ready:"Условия отправки выполнены",
  threshold:"Мало чужих сообщений для рассылки",
  shared:"Мало чужих сообщений после последней нашей публикации",
  rules_checked:"Проверены правила чата",
};

const gaps = {
  missing:"Точка отсчёта вне истории",
  overlap:"Нет совпадения с предыдущей частью истории",
  limit:"Достигнут предел просмотра истории",
  unavailable:"MAX не загрузил всю историю",
};

export function chatCheckEvent(campaign:number, chat:{id:string;name:string}, pass:number,
  check:{reason:string;count?:number;threshold?:number;shared?:number;gap?:keyof typeof gaps;retry?:boolean}):LogEvent {
  const {reason,count,shared,gap,retry}=check;
  const normal=["ready","threshold","shared","daily_limit","daily_campaign_limit","daily_window","previous","rules_checked"].includes(reason);
  const details=["Обход №"+pass];
  if(count!==undefined) details.push("Для рассылки "+count+" из "+(check.threshold??25));
  if(shared!==undefined) details.push("После нашего поста "+shared+" из 10");
  if(gap) details.push(gaps[gap]);
  if(retry) details.push("Повторная проверка через 2 секунды");
  return {
    scope:"mailing",campaign,chatId:chat.id,chatName:chat.name,
    level:normal?"info":"warning",stage:"Проверка чата",
    message:checkLabels[reason]??"Проверка прервана",detail:details.join(" · "),
  };
}

export function errorLabel(error:unknown) {
  if(!(error instanceof Error)) return "Неизвестный сбой";
  if(error.name==="TimeoutError"||error.constructor.name==="LoadingTimeout") return "Истекло время ожидания MAX";
  const labels:Record<string,string>={
    "MAX access interrupted":"MAX запросил вход или ограничил доступ",
    "Expected one MAX tab":"Не удалось определить единственную вкладку рассылки",
    "Emergency stop":"Аварийная остановка",
    "Scheduler shutdown":"Планировщик завершает работу",
    "Changed chat":"Адрес чата изменился",
    "Unconfirmed send":"MAX не подтвердил отправку",
    "Draft mismatch":"Черновик, адрес или условия отправки изменились",
    "Destination or material changed during preparation":"Во время подготовки изменился получатель или материал",
    "Unresolved operation or changed list":"Есть незавершённая операция или изменился список чатов",
    "Missing campaign catalog":"Каталог рассылок недоступен",
    "Unverified counters":"Счётчики не прошли проверку",
    "Unconfirmed publication":"Не удалось подтвердить новую публикацию",
    "Материал не найден":"Материал не найден",
    "Нет новых объявлений, картинок и ссылок.":"Нет доступных материалов",
    "Нет подходящих материалов.":"Нет подходящих материалов",
    "В канале уже есть это объявление.":"Объявление уже опубликовано",
    "MAX открыл другой пост.":"Открыт другой исходный пост",
    "MAX открыл канал, но не удалось подтвердить ссылку на пост.":"Не удалось подтвердить ссылку на пост в открытом канале",
    "MAX не загрузил исходный пост.":"Исходный пост не загрузился",
    "В исходном посте есть видео или аудио. Поддерживаются только фотографии.":"Видео и аудио не поддерживаются",
    "Проверьте изображение ежедневного баннера в MAX.":"Ожидалось одно изображение ежедневного баннера",
    "Укажите ссылку на ежедневный баннер.":"Нет ссылки на ежедневный баннер",
    "В канале есть черновик с вложением. Проверьте его в MAX.":"Черновик с вложением",
    "В канале есть текстовый черновик. Проверьте его в MAX.":"Текстовый черновик",
    "Текстовый черновик в канале не совпадает с доступными объявлениями. Проверьте его в MAX.":"Черновик не совпадает с объявлениями",
    "Редактор канала недоступен для ввода. Проверьте права публикации.":"Нет доступа к редактору канала",
    "В служебной вкладке MAX есть черновик или открыто окно. Проверьте вкладку.":"Черновик или открытое окно в служебной вкладке",
    "Проверьте черновик на вкладке источника MAX.":"Черновик на вкладке источника",
    "Проверьте черновик. Время публикации или настройки изменились.":"Изменились настройки или время публикации",
    "Проверьте канал и время выезда.":"Изменился канал или прошло время выезда",
    "Проверьте адрес или вложение в переписке.":"Изменился адрес или вложение",
    "Проверьте адрес или черновик в переписке.":"Изменился адрес или черновик",
    "Открыт другой чат.":"Открыт другой чат",
    "Открыта другая переписка.":"Открыта другая переписка",
    "Источник изображения не подтверждён.":"Источник изображения не подтверждён",
    "MAX не вернул изображение объявления.":"Изображение недоступно",
    "Не все изображения добавлены.":"Загружены не все изображения",
    "Текст черновика отличается от объявления.":"Текст черновика отличается от объявления",
    "Ссылки в черновике отличаются от исходного поста.":"Ссылки в черновике отличаются от исходного поста",
    "Число вложений изменилось.":"Число вложений изменилось",
    "Публикация уже проверена.":"Публикация уже проверена",
    "Проверьте ссылку на исходный пост.":"Неверная ссылка на исходный пост",
    "Обновите страницу. Настройки изменились.":"Настройки изменились. Обновите страницу",
    "Сначала сверьте последнюю публикацию.":"Нужна сверка последней публикации",
    "MAX ещё загружает чат. Предыдущее подтверждение сохранено. Повторите проверку.":"Чат ещё загружается. Предыдущее подтверждение сохранено",
  };
  if(Object.hasOwn(labels,error.message)) return labels[error.message];
  if(/Page crashed/i.test(error.message)) return "Аварийное завершение вкладки MAX";
  if(/Browser disconnected|Browser closed|Connection closed/i.test(error.message)) return "Потеряна связь с Chromium";
  if(/Target page, context or browser has been closed|Target closed/i.test(error.message))
    return "Вкладка или браузер закрыты";
  if(/ECONNREFUSED|ECONNRESET|ETIMEDOUT|connection terminated/i.test(error.message))
    return "Соединение прервано";
  if(/^(?:22|23|40|42|53|57|08)[A-Z0-9]{3}$/.test(String((error as Error & {code?:string}).code))) return "Ошибка PostgreSQL";
  return "Не удалось завершить операцию";
}
