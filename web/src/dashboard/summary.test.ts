import { test } from "node:test";
import assert from "node:assert/strict";
import { scheduleView, stats, summaryRows } from "./summary.ts";
import type { Report } from "./report.ts";

const at=(iso:string)=>Date.parse(iso);
const now=at("2026-12-25T09:00:00+07:00");
const report:Report={
  cursor:0,completedPasses:4,pass:5,current:"A",nextAt:at("2026-12-25T09:18:04+07:00"),
  run:{status:"running",end:at("2026-12-25T23:00:00+07:00")},
  chats:[
    {id:"1",name:"A",threshold:25,entries:[
      {at:at("2026-12-24T22:00:00+07:00"),source:"snapshot",threshold:25},
      {at:at("2026-12-25T07:37:32+07:00"),source:"confirmed",threshold:25}],
      check:{at:1,reason:"confirmed"}},
    {id:"2",name:"B",threshold:25,entries:[{at:at("2026-12-24T22:54:28+07:00"),source:"snapshot",threshold:25}],
      check:{at:2,reason:"threshold",count:3,gap:"missing"}},
    {id:"3",name:"C",threshold:25,entries:[],check:{at:3,reason:"ready",count:25}}
  ]
};

test("chats are sorted by the last publication and get their badges and details",()=>{
  const rows=summaryRows(report,now);
  assert.deepEqual(rows.map(row=>row.name),["A","B","C"]);
  assert.deepEqual(rows.map(row=>row.anchor),["chat-0","chat-1","chat-2"]);
  assert.deepEqual(rows.map(row=>row.sent),[1,0,0]);
  assert.deepEqual(rows.map(row=>row.variant),["success","warning","info"]);
  assert.equal(rows[0].status,"Отправлено");
  assert.equal(rows[0].detail,null);
  assert.equal(rows[1].detail,"Точка отсчёта вне истории · Осталось 22");
  assert.equal(rows[2].status,"Порог достигнут · 25 из 25");
  assert.equal(rows[2].detail,"Осталось 0");
  assert.deepEqual(rows.map(row=>row.next),["Следующий · 09:18:04",null,null]);
});

test("the chat awaiting review is marked and loses its progress detail",()=>{
  const rows=summaryRows({...report,pending:"2"},now);
  assert.equal(rows[1].status,"Нужна сверка");
  assert.equal(rows[1].variant,"danger");
  assert.equal(rows[1].detail,null);
  assert.ok(rows.every(row=>row.next===null));
});

test("schedule explains the wait between passes and pauses freeze the countdown",()=>{
  const view=scheduleView(report,now);
  assert.equal(view.nextChat,"A");
  assert.equal(view.nextCheck,"25.12.2026, 09:18:04");
  assert.equal(view.nextPass,"25.12.2026, 09:18:04");
  assert.equal(view.passNote,"Старт прохода №5");
  assert.equal(view.progress,"Завершено проходов 4 · Проверено 0 из 3");
  assert.equal(view.stop," · Остановка в 25.12.2026, 23:00:00");
  assert.equal(view.frozen,null);
  const pausedAt=at("2026-12-25T09:10:00+07:00");
  const paused=scheduleView({...report,pause:true,pausedAt},now);
  assert.equal(paused.nextCheck,"На паузе");
  assert.equal(paused.nextPass,"На паузе");
  assert.equal(paused.frozen,484000);
  assert.equal(summaryRows({...report,pause:true,pausedAt},now)[0].next,"Следующий после паузы");
});

test("totals count only publications since the Novosibirsk midnight",()=>{
  assert.deepEqual(stats(report,now),{sentToday:1,chatsToday:"1 из 3",total:3,scheduler:"Работает"});
  assert.equal(stats({...report,totalChats:4},now).chatsToday,"1 из 4");
  assert.deepEqual(stats(report,at("2026-12-26T09:00:00+07:00")).sentToday,0);
});
