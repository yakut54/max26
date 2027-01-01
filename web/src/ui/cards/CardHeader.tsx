import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Heading } from "../display/Heading.tsx";
import { PreviewImage } from "../display/PreviewImage.tsx";
import { layered, useAnchoredPopover } from "../popover.ts";
import styles from "./CardHeader.module.css";

export type CardHeaderProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  image?: { src: string; alt: string };
  initial?: string;
  status?: ReactNode;
};

function Subtitle({text}:{text:string}) {
  const root = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLSpanElement>(null);
  const [truncated,setTruncated] = useState(false);
  const [open,setOpen] = useState(false);
  useAnchoredPopover(open && truncated,trigger,panel,root,()=>setOpen(false));
  useLayoutEffect(()=>{
    const element=trigger.current!;
    const measure=()=>setTruncated(element.scrollWidth>element.clientWidth);
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return ()=>observer.disconnect();
  },[text]);
  return <span className={styles.subtitle} ref={root}
    onPointerEnter={event=>{if(event.pointerType==="mouse" && truncated) setOpen(true);}}
    onPointerLeave={event=>{if(event.pointerType==="mouse" && document.activeElement!==trigger.current) setOpen(false);}}>
    <button ref={trigger} className={styles.name} type="button" disabled={!truncated}
      aria-expanded={truncated?open:undefined} onFocus={()=>setOpen(true)}
      onBlur={()=>setOpen(false)} onClick={()=>setOpen(true)}
      onKeyDown={event=>{if(event.key==="Escape") setOpen(false);}}>
      {text}
    </button>
    {(layered||open) && <span ref={panel} className={styles.fullName} aria-hidden="true"
      {...(layered?{popover:"auto" as const}:{})}>{text}</span>}
  </span>;
}

export function CardHeader({ title, subtitle, image, initial, status }: CardHeaderProps) {
  return (
    <div className={styles.header}>
      {image && (
        <a href={image.src} target="_blank" rel="noreferrer">
          <PreviewImage className={styles.image} src={image.src} alt={image.alt} loading="eager" />
        </a>
      )}
      {!image && initial && <span aria-hidden="true" className={styles.initial}>{initial}</span>}
      <div className={styles.heading}>
        <Heading level={2} className={styles.title}>{title}</Heading>
        {typeof subtitle==="string" ? <Subtitle text={subtitle}/> : subtitle}
        {status}
      </div>
    </div>
  );
}
