import assert from "node:assert/strict";
import { test } from "node:test";
import { channelNames } from "../channel-export.ts";

test("the export preserves catalog order and duplicate names, excluding archived chats", () => {
  const chats = [
    {name: "Работа ТЫВА", archived: false},
    {name: "Архив", archived: true},
    {name: "🚕 Кызыл", archived: false},
    {name: "Работа ТЫВА", archived: false},
  ];
  assert.deepEqual(channelNames(chats), ["Работа ТЫВА", "🚕 Кызыл", "Работа ТЫВА"]);
  assert.deepEqual(channelNames([]), []);
});
