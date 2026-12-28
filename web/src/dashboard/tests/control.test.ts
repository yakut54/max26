import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveControl, failureNotice, schedulerLabel, type Action } from "../shared/control.ts";
import type { Report } from "../shared/report.ts";

const now=Date.parse("2026-12-25T09:00:00+07:00");
const running:Report={cursor:0,completedPasses:0,nextAt:0,chats:[],run:{status:"running",end:now+3600000}};
const pausedAt=Date.parse("2026-12-25T08:18:13+07:00");
const pauseButton={action:"pause",label:"Приостановить",icon:"pause",loading:false};
const resumeButton={action:"resume",label:"Продолжить",icon:"play",loading:false};

test("control offers nothing when acting would be unsafe or impossible",()=>{
  const offline=deriveControl(null,null,now);
  assert.equal(offline.button,null);
  assert.equal(offline.text,"Нет связи с планировщиком");
  assert.equal(offline.hint,null);
  assert.equal(offline.tone,"neutral");
  const stopped=deriveControl({...running,run:{status:"stopped",end:1}},null,now);
  assert.equal(stopped.button,null);
  assert.equal(stopped.text,"Планировщик остановлен");
  const pending=deriveControl({...running,pending:"1",workerOnline:false},null,now);
  assert.equal(pending.button,null);
  assert.equal(pending.tone,"danger");
  assert.equal(schedulerLabel({...running,pending:"1",workerOnline:false},now),"Нужна сверка");
});

test("the dashboard distinguishes a scheduled retry from a stopped worker",()=>{
  const retry:Report={...running,workerOnline:true,workerFailure:{at:now,reason:"browser",retryAt:now+15000}};
  assert.equal(deriveControl(retry,null,now).text,"Восстановление");
  assert.match(failureNotice(retry)!,/Chromium недоступен.*09:00:15/);
  const stopped:Report={...running,workerOnline:false,workerFailure:{at:now,reason:"timeout"}};
  assert.equal(deriveControl(stopped,null,now).button?.action,"resume");
  assert.match(failureNotice(stopped)!,/Истекло время ожидания.*Продолжить/);
});
test("a running schedule offers pause and a frozen pause offers resume",()=>{
  assert.deepEqual(deriveControl(running,null,now),{tone:"success",text:"Работает",button:pauseButton,hint:"Пауза сохраняет очередь и остаток времени шага."});
  const paused=deriveControl({...running,pause:true,pausedAt},null,now);
  assert.equal(paused.tone,"warning");
  assert.equal(paused.text,"На паузе с 08:18:13 (Нск)");
  assert.deepEqual(paused.button,resumeButton);
  assert.equal(schedulerLabel({...running,pause:true,pausedAt},now),"Пауза");
  assert.equal(deriveControl({...running,pause:true},null,now).text,"Пауза запрошена");
  const resuming=deriveControl({...running,pausedAt},null,now);
  assert.equal(resuming.text,"Возобновление…");
  assert.equal(resuming.tone,"info");
});

test("a requested command is shown as in progress until the feed confirms it",()=>{
  for(const action of ["pause","resume"] as Action[]){
    const view=deriveControl(running,action,now);
    assert.equal(view.tone,"info");
    assert.deepEqual(view.button,{...(action==="pause"?pauseButton:resumeButton),loading:true});
    assert.equal(deriveControl({...running,pending:"1",workerOnline:false},action,now).button,null);
  }
});

test("a live send allows pause and becomes a warning only after interruption",()=>{
  const sending={...running,pending:"1",workerOnline:true};
  assert.deepEqual(deriveControl(sending,null,now).button,pauseButton);
  assert.equal(schedulerLabel(sending,now),"Отправляем…");
  assert.equal(schedulerLabel({...sending,run:{status:"stopped",end:now}},now),"Нужна сверка");
});

test("a finished schedule is reported as finished while pause stays available for the next run",()=>{
  const finished={...running,run:{status:"finished" as const,end:now-1}};
  const view=deriveControl(finished,null,now);
  assert.equal(view.text,"Завершён");
  assert.equal(view.tone,"neutral");
  assert.deepEqual(view.button,pauseButton);
  assert.equal(schedulerLabel(finished,now),"Завершён");
});
