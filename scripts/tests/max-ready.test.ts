import { test } from "node:test";
import assert from "node:assert/strict";
import { LoadingTimeout, stableValue } from "../max/max-ready.ts";

test("a late media block replaces an early empty reading inside the quiet window",async()=>{
  const start=Date.now();
  const value=await stableValue(()=>{
    const elapsed=Date.now()-start;
    return Promise.resolve(elapsed<100 ? {tiles:0,images:[]} : {tiles:1,images:["photo.jpg"]});
  },300,2000);
  assert.deepEqual(value,{tiles:1,images:["photo.jpg"]});
});

test("a tile whose image is still loading stays inconclusive until the image appears",async()=>{
  const start=Date.now();
  const value=await stableValue(()=>{
    const elapsed=Date.now()-start;
    return Promise.resolve(elapsed<150 ? undefined : {tiles:1,images:["photo.jpg"]});
  },80,2000);
  assert.deepEqual(value,{tiles:1,images:["photo.jpg"]});
});

test("a state that never settles times out instead of returning a guess",async()=>{
  await assert.rejects(stableValue(()=>Promise.resolve(undefined),80,400),LoadingTimeout);
});
