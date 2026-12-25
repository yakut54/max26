import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "./Icon.tsx";
import { matchPrefix, moveActive } from "../lib/listbox.ts";
import styles from "./Select.module.css";

export type SelectOption = {value:string; label:string};
export type SelectProps = {
  options:SelectOption[];
  value:string;
  onChange:(value:string)=>void;
  label?:string;
  placeholder?:string;
  "aria-label"?:string;
  className?:string;
  disabled?:boolean;
};

// The open list is shown in the browser top layer, above every card. Browsers without the Popover API
// get the same list positioned absolutely inside the control.
const layered=typeof HTMLElement!=="undefined"&&typeof HTMLElement.prototype.showPopover==="function";
const navigation=["ArrowDown","ArrowUp","Home","End"];

// Custom single-choice list. Focus stays on the trigger, the highlighted option follows aria-activedescendant.
export function Select({options,value,onChange,label,placeholder="Выберите…","aria-label":ariaLabel,className,disabled=false}:SelectProps) {
  const id=useId();
  const listId=id+"-list";
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const optionEls=useRef<(HTMLDivElement|null)[]>([]);
  const typed=useRef({text:"",timer:undefined as ReturnType<typeof setTimeout>|undefined});
  // A keyboard pick or a light dismiss is followed by the trigger click; that click must not reopen the list.
  const swallowClick=useRef(false);
  const [open,setOpen]=useState(false);
  const selected=Math.max(0,options.findIndex(option=>option.value===value));
  const [active,setActive]=useState(selected);
  const current=options[selected];

  const close=()=>setOpen(false);
  const show=(index:number)=>{ setActive(index); setOpen(true); };
  const choose=(index:number)=>{
    setOpen(false);
    const option=options[index];
    if(option&&option.value!==value) onChange(option.value);
  };

  useLayoutEffect(()=>{
    const popup=list.current, anchor=trigger.current;
    if(!layered||!popup||!anchor) return;
    if(!open){ if(popup.matches(":popover-open")) popup.hidePopover(); return; }
    const place=()=>{
      const rect=anchor.getBoundingClientRect();
      const below=innerHeight-rect.bottom-16, above=rect.top-16;
      // Open upwards when the list does not fit below the control and there is more room above.
      const upwards=popup.scrollHeight>below&&above>below;
      popup.style.minWidth=rect.width+"px";
      popup.style.maxWidth="calc(100vw - "+Math.max(0,rect.left)+"px - 8px)";
      popup.style.left=rect.left+"px";
      popup.style.top=upwards?"auto":rect.bottom+6+"px";
      popup.style.bottom=upwards?innerHeight-rect.top+6+"px":"auto";
      popup.style.maxHeight=Math.max(140,upwards?above:below)+"px";
    };
    if(!popup.matches(":popover-open")) popup.showPopover();
    place();
    addEventListener("resize",place);
    addEventListener("scroll",place,true);
    return ()=>{
      removeEventListener("resize",place);
      removeEventListener("scroll",place,true);
    };
  },[open]);

  useEffect(()=>{
    const popup=list.current;
    if(!layered||!popup) return;
    // Clicking outside or pressing Escape closes the browser popover; mirror that in the component state.
    const sync=()=>{ if(!popup.matches(":popover-open")) setOpen(false); };
    popup.addEventListener("toggle",sync);
    return ()=>popup.removeEventListener("toggle",sync);
  },[]);

  useEffect(()=>{
    if(!open||layered) return;
    const dismiss=(event:PointerEvent)=>{ if(!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown",dismiss);
    return ()=>document.removeEventListener("pointerdown",dismiss);
  },[open]);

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
    if(event.key==="Tab"||open&&event.key==="Escape"){ setOpen(false); return; }
    if(navigation.includes(event.key)){
      event.preventDefault();
      const next=moveActive(count,open?active:selected,event.key);
      if(open) setActive(next);
      else show(event.key==="Home"||event.key==="End"?next:selected);
      return;
    }
    if(event.key==="Enter"||event.key===" "){
      event.preventDefault();
      swallowClick.current=true;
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
      aria-labelledby={label?id+" "+id+"-label":undefined} aria-label={ariaLabel}
      aria-activedescendant={open?listId+"-"+active:undefined}
      onKeyDown={onKeyDown} onKeyUp={event=>{ if(event.key===" ") event.preventDefault(); }}
      onPointerDown={()=>{ swallowClick.current=layered&&!!list.current?.matches(":popover-open"); }}
      onClick={()=>{ if(swallowClick.current){ swallowClick.current=false; return; } if(open) close(); else show(selected); }}>
      <span className={styles.value} data-placeholder={!current||undefined}>{current?.label??placeholder}</span>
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
