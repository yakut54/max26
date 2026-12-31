import { defaultWindow } from "../admin/admin-model.ts";
import { type Autopost, channel, prefix, dailyBanner } from "./autopost-model.ts";

export function initialAutopost(): Autopost {
  return {
    target: {
      id: channel,
      name: "Грузы, пассажиры, подработка: Красноярск • Хакасия • Кызыл",
    },
    sources: [
      { id: "/-70946073315842", name: "ПОПУТЧИК КРАСНОЯРСК ТЫВА" },
      { id: "/-70664673965336", name: "🚕КЫЗЫЛ-АБАКАН-КРАСНОЯРСК-КЫЗЫЛ🚖" },
      { id: "/-70997954617474", name: "Попутчик Кызыл Абакан Кызыл 1300" },
      { id: "/-77432591629000", name: "Бла-бла-кар Сибирь" },
      { id: "/-70956608795955", name: "ПОПУТЧИК КЫЗЫЛ-АБАКАН 1300-1500₽" },
    ],
    greeting: prefix + "AaKV7o7pTNw",
    banner: dailyBanner,
    links: [
      "AaKr9yLcX-k",
      "AaKrMOwSON0",
      "AaKq4bs0bn4",
      "AaKqyDp2eZ0",
      "AaKqSHQfbrk",
      "AaKn346eRRk",
      "AaKm-NdWNGw",
      "AaKmueVDQro",
      "AaKmuRktKbk",
      "AaKmoogHN48",
      "AaKlHRDeYSI",
      "AaKh_EJqfRk",
      "AaKh9Fk4bEU",
      "AaKdJnKZdPE",
      "AaKcq16BBXU",
      "AaKYau8MAZA",
      "AaKXp3F-Zxk",
      "AaKXlMdzeaI",
      "AaKXF91LRs4",
      "AaKWQ-r_Zc8",
    ].map((id) => prefix + id),
    periodHours: 1,
    cycle: [
      "listing",
      "image",
      "listing",
      "link",
      "listing",
      "listing",
      "listing",
      "image",
      "link",
      "listing",
    ],
    ...defaultWindow,
    status: "draft",
  };
}
