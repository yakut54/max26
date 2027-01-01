import { test } from "node:test";
import assert from "node:assert/strict";
import { chatCheckEvent, errorLabel } from "../events/event-model.ts";
import { eventConditions } from "../events/event-store.ts";
import { currentWorkspace } from "../db/workspace.ts";
import { parseTrip } from "../passenger/passenger.ts";

test("a chat check records both counters and the next attempt",()=>{
  const event=chatCheckEvent(2,{id:"/-1",name:"Чат"},99,{
    reason:"incomplete",count:16,shared:8,gap:"missing",retry:true,
  });
  assert.equal(event.level,"warning");
  assert.match(event.detail!,/16 из 25.*8 из 10.*Точка отсчёта вне истории.*через 2 секунды/);
});

test("event filters always scope the query and use a Novosibirsk calendar day",()=>{
  const start=Date.parse("2026-12-27T00:00:00+07:00");
  const filter={scope:"2",level:"error",query:"Тест",date:start+3600000,page:1};
  const {where,values}=eventConditions(filter);
  assert.match(where,/workspace=\$1.*scope='mailing'.*campaign=\$2/);
  assert.deepEqual(values,[currentWorkspace(),2,"error",start,start+86400000,"Тест"]);
  assert.ok(!where.includes(filter.query));
  assert.throws(()=>eventConditions({...filter,scope:"unexpected"}));
  assert.throws(()=>eventConditions({...filter,page:-1}));
});

test("logs do not expose the raw browser error or message body",()=>{
  const failure=Error("Private message and session content");
  assert.equal(errorLabel(failure),"Не удалось завершить операцию");
  failure.name="TimeoutError";
  assert.equal(errorLabel(failure),"Истекло время ожидания MAX");
  const now=Date.parse("2026-12-27T10:00:00+07:00");
  const reasons:string[]=[];
  const message={key:"1",forwarded:false,at:now,text:"Сегодня в 07:00 нужны пассажиры из Кызыла в Абакан"};
  assert.equal(parseTrip(message,now,reason=>reasons.push(reason)),undefined);
  assert.deepEqual(reasons,["Время выезда прошло"]);
});
