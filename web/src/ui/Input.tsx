import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import styles from "./Input.module.css";

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>,"value"|"onChange"> & {
  value?:string;
  onChange?:(value:string)=>void;
  label?:string;
  icon?:ReactNode;
  // Shows a reset button while the field has text.
  clearable?:boolean;
  className?:string;
};

export function Input({value,onChange,label,icon,clearable=false,className,id,type,...rest}:InputProps) {
  const autoId=useId();
  const inputId=id??autoId;
  return <>
    {label&&<label className={styles.label} htmlFor={inputId}>{label}</label>}
    <span className={[styles.field,className].filter(Boolean).join(" ")}>
      {icon&&<span className={styles.icon}>{icon}</span>}
      <input {...rest} id={inputId} type={type} className={styles.input} value={value} onChange={event=>onChange?.(event.target.value)}/>
      {clearable&&value&&<button type="button" className={styles.clear} aria-label="Очистить" onClick={()=>onChange?.("")}>
        <Icon name="close" size={14}/>
      </button>}
    </span>
  </>;
}
