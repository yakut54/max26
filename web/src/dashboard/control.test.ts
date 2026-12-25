import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveControl, schedulerLabel, type Action } from "./control.ts";
import type { Report } from "./report.ts";

const now=Date.parse("2026-12-25T09:00:00+07:00");
const running:Report={cursor:0,completedPasses:0,nextAt:0,chats:[],run:{status:"running",end:now+3600000}};
const pausedAt=Date.parse("2026-12-25T08:18:13+07:00");
const pauseButton={action:"pause",label:"Пауза",icon:"⏸",loading:false};
const resumeButton={action:"resume",label:"Продолжить",icon:"▶",loading:false};

test("control offers nothing when acting would be unsafe or impossible",()=>{
  const offline=deriveControl(null,null,now);
  assert.equal(offline.button,null);
  assert.equal(offline.text,"Нет связи с планировщиком");
  assert.equal(offline.hint,null);
  const stopped=deriveControl({...running,run:{status:"stopped",end:1}},null,now);
  assert.equal(stopped.button,null);
  assert.equal(stopped.text,"Планировщик остановлен");
  const pending=deriveControl({...running,pending:"1"},null,now);
  assert.equal(pending.button,null);
  assert.equal(pending.tone,"review");
  assert.equal(schedulerLabel({...running,pending:"1"},now),"Нужна сверка");
});

test("a running schedule offers pause and a frozen pause offers resume",()=>{
  assert.deepEqual(deriveControl(running,null,now),{tone:"run",text:"Работает",button:pauseButton,hint:"Пауза сохраняет очередь и остаток времени шага."});
  const paused=deriveControl({...running,pause:true,pausedAt},null,now);
  assert.equal(paused.tone,"paused");
  assert.equal(paused.text,"На паузе с 08:18:13 (Нск)");
  assert.deepEqual(paused.button,resumeButton);
  assert.equal(schedulerLabel({...running,pause:true,pausedAt},now),"Пауза");
  assert.equal(deriveControl({...running,pause:true},null,now).text,"Пауза запрошена");
  assert.equal(deriveControl({...running,pausedAt},null,now).text,"Возобновление…");
});

test("a requested command is shown as in progress until the feed confirms it",()=>{
  for(const action of ["pause","resume"] as Action[]){
    const view=deriveControl(running,action,now);
    assert.equal(view.tone,"wait");
    assert.deepEqual(view.button,{...(action==="pause"?pauseButton:resumeButton),loading:true});
    assert.equal(deriveControl({...running,pending:"1"},action,now).button,null);
  }
});

test("a finished schedule is reported as finished while pause stays available for the next run",()=>{
  const finished={...running,run:{status:"finished" as const,end:now-1}};
  const view=deriveControl(finished,null,now);
  assert.equal(view.text,"Завершён");
  assert.equal(view.tone,"idle");
  assert.deepEqual(view.button,pauseButton);
  assert.equal(schedulerLabel(finished,now),"Завершён");
});
