import { type Page } from "playwright";
import { type State, type Rules } from "../scheduler/scheduler.ts";
import { type Catalog } from "../admin/admin-model.ts";

export type Message = {text:string;html:string;image:{data:number[]};version:string;mime:string;filename:string;bold:number};
export type Input = {
  managed?:boolean;
  rules: Rules & { dailyStartHour:number; dailyStopHour:number };
  message: Message;
  second?: Message;
};
export const href = "https://max.ru/channel_gruzidogruzipereezdKrai";

export type Editor = {
  page: Page;
  state: State;
  rules: Rules;
  managed: boolean;
  end: number;
  settings: () => Catalog;
  message: Message;
  previous: Set<string>;
  stage: string;
};
