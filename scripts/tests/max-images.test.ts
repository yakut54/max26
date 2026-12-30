import { test } from "node:test";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { getImages } from "../max/max-messages.ts";

const message = (src:string) => ({key:"1",text:"",forwarded:false,images:[src]});
const webp=Buffer.from("524946463e70000057454250","hex");

test("only the two MAX photo servers are allowed and redirects stay disabled", async()=>{
  const page={context:()=>({request:{get:async (_url:string,options:{maxRedirects:number})=>{
    assert.equal(options.maxRedirects,0);
    return {ok:()=>true,headers:()=>({"content-type":"image/webp"}),body:async()=>webp,dispose:async()=>{}};
  }}})} as unknown as Page;
  for(const host of ["i.oneme.ru","i.cdn.oneme.ru"]){
    const result=await getImages(page,message("https://"+host+"/image"));
    assert.equal(result[0].data,webp.toString("base64"));
  }
  for(const url of ["http://i.cdn.oneme.ru/a","https://i.cdn.oneme.ru.example/a","https://i.oneme.ru@other.example/a"])
    await assert.rejects(getImages(page,message(url)),/Источник изображения/);
});

test("a response claiming to be a photo must have the expected file signature",async()=>{
  const page={context:()=>({request:{get:async()=>({
    ok:()=>true,headers:()=>({"content-type":"image/jpeg"}),body:async()=>webp,dispose:async()=>{},
  })}})} as unknown as Page;
  await assert.rejects(getImages(page,message("https://i.cdn.oneme.ru/image")),/не вернул изображение/);
});
