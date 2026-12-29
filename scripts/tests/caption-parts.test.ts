import { test } from "node:test";
import assert from "node:assert/strict";
import { partsHtml } from "../db/catalog.ts";

test("caption parts build bold segments and links the way the seeded materials do",()=>{
  const {html,bold}=partsHtml([
    {text:"Всем привет)\n\nНаша биржа "},
    {text:"GD trans auto",bold:true},
    {text:" открылась!\n\nНаш сайт: "},
    {text:"https://gdtransauto.ru",href:"https://gdtransauto.ru"},
  ]);
  assert.equal(bold,1);
  assert.equal(html,
    "Всем привет)<br><br>Наша биржа <b>GD trans auto</b> открылась!<br><br>Наш сайт: "+
    '<a href="https://gdtransauto.ru">https://gdtransauto.ru</a>');
});

test("caption parts escape markup and reject links without a scheme",()=>{
  assert.equal(partsHtml([{text:"a & <b>\n"}]).html,"a &amp; &lt;b&gt;<br>");
  assert.throws(()=>partsHtml([{text:"сайт",href:"gdtransauto.ru"}]),/http/);
  assert.equal(partsHtml([{text:"сайт",href:'https://x.ru/" onmouseover="x'}]).html,
    '<a href="https://x.ru/&quot; onmouseover=&quot;x">сайт</a>');
});
