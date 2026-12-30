import { test } from "node:test";
import assert from "node:assert/strict";
import type { BrowserContext, Page } from "playwright";
import { normalizeLineBreaks } from "../max/max-messages.ts";
import { editorText, matchingMessage, prepareMessage } from "../max/max-editor.ts";
import { linkedHtml, readLinks } from "../max/message-links.ts";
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

test("MAX can strip spaces before a newline without changing the caption", () => {
  const text = "Условия подачи рекламы \nуточняйте у администратора канала";
  assert.equal(editorText(text), text.replace(" \n", "\n"));
  assert.notEqual(editorText(text), editorText(text.replace("подачи ", "подачи  ")));
  assert.notEqual(editorText(text), editorText(text.replace("\n", "\n\n")));
  assert.equal(editorText(text.replace(" \n","\u00a0\r\n")),editorText(text));
  assert.equal(editorText("А\u202fБ"),"А Б");
  assert.notEqual(editorText("А Б"),editorText("АБ"));
});

test("MAX can remove spaces at several line breaks in the same post", () => {
  const text = "Кызыл → Абакан  \r\n🚗  Два места\u00a0\n \rВыезд 07:30\t\nТелефон";
  const expected = "Кызыл → Абакан\n🚗  Два места\n\nВыезд 07:30\nТелефон";
  assert.equal(editorText(text), expected);
  const post = { key:"source", text, forwarded:false, images:["photo"] };
  const match = (copy:string) => matchingMessage([{ ...post, key:"published", text:copy }], post, new Set());
  assert.equal(match(expected), "published");
  assert.equal(match(expected.replace("07:30", "07:31")), undefined);
  assert.equal(match(expected.replace("\n\n", "\n")), undefined);
  assert.equal(match(expected.replace("🚗  Два", "🚗 Два")), undefined);
});

test("a repost preserves the clickable label and confirms the exact destination", () => {
  const text = "Условия подачи рекламы \nуточняйте у администратора канала";
  const links = [{ text: "администратора", href: "https://max.ru/u/example" }];
  assert.equal(linkedHtml(text, links),
    'Условия подачи рекламы <br>уточняйте у <a href="https://max.ru/u/example">администратора</a> канала');
  const post = { key: "source", text, links, forwarded: false, images: ["banner"] };
  const receipt = { ...post, key: "copy" };
  const match = (copy: typeof receipt & {photoCount?:number}) => matchingMessage([copy], post, new Set());
  assert.equal(match(receipt), "copy");
  assert.equal(match({ ...receipt, links: [] }), undefined);
  assert.equal(match({ ...receipt, links: [{ ...links[0], href: "https://max.ru/u/other" }] }), undefined);
  assert.equal(match({ ...receipt, images: [] }), undefined);
  assert.equal(match({ ...receipt, photoCount: 2 }), undefined);
});

test("repost markup escapes text and rejects unsafe or ambiguous links", () => {
  const link = { text: "А & Б", href: "https://max.ru/u/example?a=1&b=2" };
  assert.equal(linkedHtml("<А & Б>", [link]),
    '&lt;<a href="https://max.ru/u/example?a=1&amp;b=2">А &amp; Б</a>&gt;');
  assert.throws(() => linkedHtml(link.text, [{ ...link, href: "javascript:alert(1)" }]));
  assert.throws(() => linkedHtml("А & Б, А & Б", [link]));
});

test("MAX phone links remain visible text while the profile link is preserved",()=>{
  const anchors=[
    {protocol:"tel:",href:"tel:+70000000000",textContent:"+7 000 000 00 00"},
    {protocol:"https:",href:"https://max.ru/u/example",textContent:"администратор"},
  ] as unknown as Element[];
  const links=readLinks(anchors);
  assert.deepEqual(links,[{href:"https://max.ru/u/example",text:"администратор"}]);
  assert.equal(linkedHtml("+7 000 000 00 00 · администратор",links),
    '+7 000 000 00 00 · <a href="https://max.ru/u/example">администратор</a>');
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
