import { type InputHTMLAttributes, type ReactNode } from "react";
import { Field } from "./Field.tsx";
import { Icon } from "../display/Icon.tsx";
import styles from "./Input.module.css";

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>,"value"|"onChange"> & {
  value?:string;
  onChange?:(value:string)=>void;
  label?:string;
  icon?:ReactNode;
  trailing?:ReactNode;
  hint?:string;
  // Shows a reset button while the field has text.
  clearable?:boolean;
  className?:string;
};

export function Input({value,onChange,label,icon,trailing,hint,clearable=false,className,id,type,...rest}:InputProps) {
  return <Field label={label} id={id}>{inputId=><>
    <span className={[styles.field,className].filter(Boolean).join(" ")}>
      {icon&&<span className={styles.icon}>{icon}</span>}
      <input {...rest} id={inputId} type={type} className={styles.input} value={value} onChange={event=>onChange?.(event.target.value)}/>
      {trailing&&<span className={styles.trailing}>{trailing}</span>}
      {clearable&&value&&<button type="button" className={styles.clear} aria-label="Очистить" onClick={()=>onChange?.("")}>
        <Icon name="close" size={14}/>
      </button>}
    </span>
    {hint&&<p className={styles.hint}>{hint}</p>}
  </>}</Field>;
}
