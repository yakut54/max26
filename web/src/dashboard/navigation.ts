import { useEffect, useState } from "react";

export const pages = ["Обзор", "Рассылки", "Автопостинг", "Чаты", "Журнал", "Профиль"] as const;
export type Page = (typeof pages)[number];
const paths:Record<Page,string> = {
  Обзор:"overview", Рассылки:"mailings", Автопостинг:"autopost", Чаты:"chats", Журнал:"journal", Профиль:"profile",
};
type JournalFilters = {chatId?:string; campaign?:string; date?:number; number?:number};
const positive = (value:string|null) => value && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 1;

export function readRoute(hash:string) {
  const [path,query]=hash.slice(1).split("?",2);
  const manage=path==="chats/manage" || path==="chats/archive";
  const archive=path==="chats/archive" || path==="mailings/archive";
  const events=path==="journal/events";
  const page:Page=manage?"Чаты":archive?"Рассылки":events?"Журнал":pages.find(name=>paths[name]===path)??"Обзор";
  const params=new URLSearchParams(page==="Журнал"&&!events?query:undefined);
  const chatId=params.get("chat")??"";
  const campaign=params.get("campaign")??"";
  const date=params.get("date");
  return {
    page,manage,events,archive,
    chatId:/^\/-\d+$/.test(chatId)?chatId:"",
    campaign:/^(auto|[1-9]\d{0,8})$/.test(campaign)?campaign:"",
    date:date && /^\d{1,13}$/.test(date)?Number(date):undefined,
    number:positive(params.get("page")),
  };
}

export function pageUrl(page:Page, filters:JournalFilters={}) {
  const params=new URLSearchParams();
  if(page==="Журнал"){
    if(filters.chatId) params.set("chat",filters.chatId);
    if(filters.campaign) params.set("campaign",filters.campaign);
    if(filters.date!==undefined) params.set("date",String(filters.date));
    if(filters.number && filters.number>1) params.set("page",String(filters.number));
  }
  return "#"+paths[page]+(params.size?"?"+params:"");
}

export function useDashboardNavigation(){
  const [hash,setHash]=useState(()=>window.location.hash);
  useEffect(()=>{
    const sync=()=>setHash(window.location.hash);
    window.addEventListener("hashchange",sync);
    window.addEventListener("popstate",sync);
    return ()=>{
      window.removeEventListener("hashchange",sync);
      window.removeEventListener("popstate",sync);
    };
  },[]);
  const route=readRoute(hash);
  function navigate(target:string,replace=false){
    if(target===window.location.hash) return;
    if(replace) window.history.replaceState(null,"",target);
    else window.history.pushState(null,"",target);
    setHash(target);
    if(!replace) window.scrollTo(0,0);
  }
  function filterJournal(patch:JournalFilters){
    navigate(pageUrl("Журнал",{...route,number:1,...patch}),true);
  }
  return {route,navigate,filterJournal};
}
