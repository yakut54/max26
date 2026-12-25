import { test } from "node:test";
import assert from "node:assert/strict";
import { pageItems } from "./pagination.ts";

test("short lists show every page",()=>{
  assert.deepEqual(pageItems(1,0),[]);
  assert.deepEqual(pageItems(1,1),[1]);
  assert.deepEqual(pageItems(3,7),[1,2,3,4,5,6,7]);
});

test("long lists keep the first, the last and the current page with its neighbours",()=>{
  assert.deepEqual(pageItems(1,10),[1,2,"…",10]);
  assert.deepEqual(pageItems(2,10),[1,2,3,"…",10]);
  assert.deepEqual(pageItems(5,10),[1,"…",4,5,6,"…",10]);
  assert.deepEqual(pageItems(9,10),[1,"…",8,9,10]);
  assert.deepEqual(pageItems(10,10),[1,"…",9,10]);
  assert.deepEqual(pageItems(4,8),[1,"…",3,4,5,"…",8]);
});
