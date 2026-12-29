import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../display/Icon.tsx";
import { matchPrefix, moveActive } from "../../lib/listbox.ts";
import { layered, useAnchoredPopover } from "../popover.ts";
import styles from "./Select.module.css";

export type SelectOption = {value:string; label:string};
export type SelectProps = {
  options:SelectOption[];
  value:string;
  onChange:(value:string)=>void;
  label?:ReactNode;
  suffix?:ReactNode;
  placeholder?:string;
  "aria-label"?:string;
  className?:string;
  disabled?:boolean;
};

const navigation=["ArrowDown","ArrowUp","Home","End"];

// Custom single-choice list. Focus stays on the trigger, the highlighted option follows aria-activedescendant.
export function Select({options,value,onChange,label,suffix,placeholder="Выберите…","aria-label":ariaLabel,className,disabled=false}:SelectProps) {
  const id=useId();
  const listId=id+"-list";
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const optionEls=useRef<(HTMLDivElement|null)[]>([]);
  const typed=useRef({text:"",timer:undefined as ReturnType<typeof setTimeout>|undefined});
  const [open,setOpen]=useState(false);
  const selected=Math.max(0,options.findIndex(option=>option.value===value));
  const [active,setActive]=useState(selected);
  const current=options[selected];
  const popover=useAnchoredPopover(open,trigger,list,root,()=>setOpen(false));

  const close=()=>setOpen(false);
  const show=(index:number)=>{ setActive(index); setOpen(true); };
  const choose=(index:number)=>{
    setOpen(false);
    const option=options[index];
    if(option&&option.value!==value) onChange(option.value);
  };

  useEffect(()=>{
    if(!open) return;
    const item=optionEls.current[active], popup=list.current;
    if(!item||!popup) return;
    const top=item.offsetTop, bottom=top+item.offsetHeight;
    if(top<popup.scrollTop) popup.scrollTop=top;
    else if(bottom>popup.scrollTop+popup.clientHeight) popup.scrollTop=bottom-popup.clientHeight;
  },[active,open]);

  const onKeyDown=(event:KeyboardEvent<HTMLButtonElement>)=>{
    const count=options.length;
    if(!count) return;
    if(event.key==="Tab"||open&&event.key==="Escape"){
      // Escape of an open list belongs to the list alone. The browser light dismiss is cancelled too:
      // the list is already closed by then, and the dismiss would otherwise close a panel around it.
      if(open&&event.key==="Escape"){ event.preventDefault(); event.stopPropagation(); }
      setOpen(false); return;
    }
    if(navigation.includes(event.key)){
      event.preventDefault();
      const next=moveActive(count,open?active:selected,event.key);
      if(open) setActive(next);
      else show(event.key==="Home"||event.key==="End"?next:selected);
      return;
    }
    if(event.key==="Enter"||event.key===" "){
      event.preventDefault();
      popover.expectClick();
      if(open) choose(active); else show(selected);
      return;
    }
    if(event.key.length===1){
      // Typing letters picks the first option that starts with them, the way a native select does.
      clearTimeout(typed.current.timer);
      typed.current.text=(typed.current.text+event.key).slice(-16);
      typed.current.timer=setTimeout(()=>{ typed.current.text=""; },700);
      const index=matchPrefix(options.map(option=>option.label),typed.current.text);
      if(index>=0){ if(open) setActive(index); else choose(index); }
    }
  };

  return <div ref={root} className={[styles.select,className].filter(Boolean).join(" ")}>
    {label&&<label className={styles.label} id={id+"-label"} htmlFor={id}>{label}</label>}
    <button ref={trigger} id={id} type="button" role="combobox" className={styles.trigger} disabled={disabled}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
      aria-labelledby={label?id+"-label":undefined} aria-label={ariaLabel}
      aria-activedescendant={open?listId+"-"+active:undefined}
      onKeyDown={onKeyDown} onKeyUp={event=>{ if(event.key===" ") event.preventDefault(); }}
      onPointerDown={popover.onTriggerPointerDown}
      onClick={()=>{ if(popover.takeExpectedClick()) return; if(open) close(); else show(selected); }}>
      <span className={styles.value} data-placeholder={!current||undefined}>{current?.label??placeholder}</span>
      {suffix && <span className={styles.suffix}>{suffix}</span>}
      <Icon name="chevron-down" size={16} className={styles.chevron}/>
    </button>
    {(layered||open)&&<div ref={list} id={listId} role="listbox" {...(layered?{popover:"auto" as const}:{})}
      className={[styles.listbox,!layered&&styles.fallback].filter(Boolean).join(" ")}
      aria-labelledby={label?id+"-label":undefined} aria-label={label?undefined:ariaLabel}
      onPointerDown={event=>event.preventDefault()}>
      {options.map((option,index)=><div key={option.value} ref={element=>{ optionEls.current[index]=element; }}
        id={listId+"-"+index} role="option" aria-selected={index===selected}
        className={[styles.option,index===active&&styles.active,index===selected&&styles.selected].filter(Boolean).join(" ")}
        onMouseEnter={()=>setActive(index)} onClick={()=>choose(index)}>
        <span className={styles.optionLabel}>{option.label}</span>
        {index===selected&&<Icon name="check" size={15} className={styles.check}/>}
      </div>)}
    </div>}
  </div>;
}
