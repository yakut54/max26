import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { chatTab } from "../max/max-tabs.ts";
import { discardOwnDraft, editorIsClear } from "../autopost/draft-recovery.ts";
import { photoDigest } from "../autopost/review.ts";

test("Chromium removes only a verified partial paste from the service editor", {
  skip: !process.env.MAX26_BROWSER_TEST,
},async()=>{
  const browser=await chromium.launch({executablePath:chromium.executablePath()});
  try {
    const page=await browser.newPage();
    const target="/-12345";
    await page.route("**/*",route=>route.fulfill({contentType:"text/html",
      body:'<main><div role="textbox" contenteditable="true" style="min-height:20px"></div></main>'}));
    await page.goto("https://web.max.ru"+target);
    const data="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    await page.evaluate(async ({name,data})=>{
      window.name=name;
      const container=document.createElement("div");
      const image=new Image();
      image.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],{type:"image/png"}));
      await image.decode();
      const button=document.createElement("button");
      button.setAttribute("aria-label","Delete attachment");
      button.onclick=()=>container.remove();
      container.append(image,button);
      document.querySelector("main")!.append(container);
    },{name:chatTab(target),data});
    const expected={photos:[photoDigest({data}),"missing"],links:[],text:"Caption"};
    assert.equal(await discardOwnDraft(page,target,expected),true);
    assert.equal(await editorIsClear(page.context(),target),true);
    const box=page.getByRole("textbox");
    await box.fill("Manual draft");
    assert.equal(await discardOwnDraft(page,target,expected).catch(()=>false),false);
    assert.equal(await box.innerText(),"Manual draft");
    await box.fill("Caption");
    assert.equal(await discardOwnDraft(page,target,expected),true);
    assert.equal(await editorIsClear(page.context(),target),true);
  } finally {
    await browser.close();
  }
});
