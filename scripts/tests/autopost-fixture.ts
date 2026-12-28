import { initialAutopost } from "../autopost/autopost-defaults.ts";

export const time=(clock:string)=>Date.parse("2026-12-27T"+clock+"+07:00");
export const config={...initialAutopost(),status:"active" as const};
