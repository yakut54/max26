import { test } from "node:test";
import assert from "node:assert/strict";
import { matchPrefix, moveActive } from "./listbox.ts";

test("arrow keys move the highlighted option and never leave the list",()=>{
  assert.equal(moveActive(5,2,"ArrowDown"),3);
  assert.equal(moveActive(5,4,"ArrowDown"),4);
  assert.equal(moveActive(5,0,"ArrowUp"),0);
  assert.equal(moveActive(5,2,"Home"),0);
  assert.equal(moveActive(5,2,"End"),4);
  assert.equal(moveActive(5,-1,"ArrowDown"),0);
  assert.equal(moveActive(5,-1,"ArrowUp"),4);
  assert.equal(moveActive(5,9,"ArrowDown"),4);
  assert.equal(moveActive(0,0,"ArrowDown"),-1);
});

test("typing letters finds the first option that starts with them",()=>{
  const labels=["Все чаты","Все объявления Тувы","Ёлки","Работа ТЫВА","РАБОТА ТЫВА"];
  assert.equal(matchPrefix(labels,"все о"),1);
  assert.equal(matchPrefix(labels,"РАБ"),3);
  assert.equal(matchPrefix(labels,"ёл"),2);
  assert.equal(matchPrefix(labels,"   "),-1);
  assert.equal(matchPrefix(labels,"нет"),-1);
});
