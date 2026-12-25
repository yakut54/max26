import { useId, type InputHTMLAttributes } from "react";
import styles from "./Input.module.css";

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {label?:string};

export function Input({label,id,className,...rest}:InputProps) {
  const autoId=useId();
  const inputId=id??autoId;
  return <>
    {label&&<label className={styles.label} htmlFor={inputId}>{label}</label>}
    <input {...rest} id={inputId} className={[styles.input,className].filter(Boolean).join(" ")}/>
  </>;
}
