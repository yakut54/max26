import { test } from "node:test";
import assert from "node:assert/strict";
import { LoadingTimeout, waitForDom } from "../max/dom-events.ts";
import { domFixture } from "./dom-fixture.ts";

test("a late attachment replaces an empty reading before the result is accepted",async()=>{
  const dom=domFixture();
  let images:string[]=[];
  const changed=setTimeout(()=>{images=["photo.jpg"];dom.mutate();},25);
  try {
    const result=await waitForDom(dom.root,async()=>images,{quiet:80,timeout:1000});
    assert.deepEqual(result,["photo.jpg"]);
    assert.equal(dom.disconnected(),true);
  } finally {clearTimeout(changed);}
});

test("image load wakes an incomplete read without polling",async()=>{
  const dom=domFixture();
  let loaded=false, reads=0;
  const timer=setTimeout(()=>{loaded=true;dom.events.dispatchEvent(new Event("load"));},150);
  try {
    const value=await waitForDom(dom.root,async()=>{reads++;return loaded?1:undefined;},{timeout:1000});
    assert.equal(value,1);
    assert.equal(reads,2);
  } finally {clearTimeout(timer);}
});

test("a timeout disconnects the observer without accepting a guess",async()=>{
  const dom=domFixture();
  let reads=0;
  await assert.rejects(waitForDom(dom.root,async()=>{reads++;return undefined;},{timeout:100}),LoadingTimeout);
  assert.equal(reads,1);
  assert.equal(dom.disconnected(),true);
});
