import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRecords, normalize, searchJournal, slicePage, sourceLabel, type JournalRecord } from "../journal/journal.ts";
import type { Report } from "../shared/report.ts";

const records:JournalRecord[] = [
  {id:"1",name:"Хакасия 24/7",at:300000,source:"confirmed",threshold:25},
  {id:"2",name:"Барахолка",at:200000,source:"snapshot",threshold:25},
  {id:"1",name:"Хакасия 24/7",at:100000,source:"snapshot",threshold:25},
  {id:"3",name:"Ёлки",at:null,source:"snapshot",threshold:25}
];

test("journal records are sorted by time and keep unknown times last",()=>{
  const report:Report={cursor:0,completedPasses:0,nextAt:0,chats:[
    {id:"1",name:"Хакасия 24/7",entries:[records[2],records[0]]},
    {id:"2",name:"Барахолка",entries:[records[1]]},
    {id:"3",name:"Ёлки",entries:[records[3]]}
  ]};
  assert.deepEqual(buildRecords(report),records);
  assert.equal(sourceLabel("snapshot"),"Из состояния");
  assert.equal(sourceLabel("confirmed"),"Подтверждено");
});

test("search ignores case, the letter ё and extra spaces and requires every term",()=>{
  assert.equal(normalize("  ЁЖИК\n Тувы "),"ежик тувы");
  assert.deepEqual(searchJournal(records,"","  ХАКАСИЯ подтверждено ").map(record=>record.at),[300000]);
  assert.deepEqual(searchJournal(records,"","елки").map(record=>record.name),["Ёлки"]);
  assert.deepEqual(searchJournal(records,"","").length,4);
  assert.equal(searchJournal(records,"","нет такого").length,0);
  assert.equal(searchJournal(records,"2","").length,1);
  assert.equal(searchJournal(records,"2","хакасия").length,0);
});

test("page stays inside the available range",()=>{
  assert.deepEqual(slicePage([1,2,3],9,2),{page:2,pages:2,start:2,rows:[3]});
  assert.deepEqual(slicePage([1,2,3],-5,2),{page:1,pages:2,start:0,rows:[1,2]});
  assert.deepEqual(slicePage([],5),{page:1,pages:0,start:0,rows:[]});
});
