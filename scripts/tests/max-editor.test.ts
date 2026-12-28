import { test } from "node:test";
import assert from "node:assert/strict";
import type { BrowserContext, Page } from "playwright";
import { normalizeLineBreaks } from "../max/max-messages.ts";
import { prepareMessage } from "../max/max-editor.ts";
import { editorIssue } from "../autopost/autopost-target.ts";
import { editorIsClear, isDraftError } from "../autopost/draft-recovery.ts";
import { chatTab, sourceTab } from "../max/max-tabs.ts";
import { config } from "./autopost-fixture.ts";
import { domFixture } from "./dom-fixture.ts";

test("line endings are equivalent without changing spaces, emoji or blank lines", () => {
  const expected = "Первая строка\n🔹  Вторая строка\n\nТретья";
  assert.equal(normalizeLineBreaks(expected.replaceAll("\n", "\r\n")), expected);
  assert.equal(normalizeLineBreaks(expected.replaceAll("\n", "\r")), expected);
  assert.notEqual(normalizeLineBreaks(expected.replace("  ", " ")), expected);
});

test("the editor can finish inserting a multiline caption after the attachment appears", async () => {
  const message = {key:"1", forwarded:false, text:"Первая\r\nВторая\r\nТретья"};
  let reads = 0;
  const dom = domFixture();
  const box = {
    isEditable: async () => true,
    focus: async () => {},
    evaluate: async (_fn: unknown, value?: unknown) => {
      if (value !== undefined) return;
      reads++;
      if (reads === 1) return "";
      if (reads === 2) {
        dom.mutate();
        return "Первая";
      }
      return "Первая\nВторая\nТретья";
    },
  };
  const send = {isVisible:async()=>true, isEnabled:async()=>true, click:()=>assert.fail("Preparation must not send")};
  let attached = false;
  const attachment = {count:async()=>{if(reads===1 && !attached) {
    attached=true;
    return 0;
  } return attached ? 1 : 0;}};
  const page = {
    url:()=> "https://web.max.ru"+config.target.id,
    locator:()=>({count:async()=>0}),
    getByRole:()=>({...dom.root,getByRole:(role:string, options?:{name:string})=>
      role === "textbox" ? box : options?.name === "Send message" ? send : attachment}),
  } as unknown as Page;
  const ready = await prepareMessage(page,message,[{data:"",type:"image/png"}],config.target);
  assert.equal(ready,send);
  assert.ok(reads > 3);
});

test("manual draft removal clears only a draft warning on the existing channel tab", async () => {
  const id = config.target.id;
  let text = "draft",
    attachments = 1,
    name = chatTab(id);
  const box = {
    count: async () => 1,
    isVisible: async () => true,
    isEditable: async () => true,
    evaluate: async () => text,
  };
  const page = {
    url: () => "https://web.max.ru" + id,
    isClosed: () => false,
    evaluate: async () => name,
    getByRole: () => ({ getByRole: () => box }),
    locator: () => ({ count: async () => attachments }),
  };
  const context = {
    pages: () => [page],
    newPage: () => assert.fail("Unexpected tab"),
  } as unknown as BrowserContext;
  assert.equal(isDraftError(editorIssue(true, 1, text, true)), true);
  assert.equal(isDraftError(editorIssue(false, 0, "", true)), false);
  assert.equal(await editorIsClear(context, id), false);
  text = "";
  assert.equal(await editorIsClear(context, id), false);
  attachments = 0;
  assert.equal(await editorIsClear(context, id), true);
  name = sourceTab;
  assert.equal(await editorIsClear(context, id), false);
});
