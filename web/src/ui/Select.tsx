import { useId, type SelectHTMLAttributes } from "react";
import styles from "./Select.module.css";

export type SelectOption = {value:string; label:string};
export type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>,"value"|"onChange"|"className"> & {
  options:SelectOption[];
  value:string;
  onChange:(value:string)=>void;
  label?:string;
  className?:string;
};

export function Select({options,value,onChange,label,id,className,...rest}:SelectProps) {
  const autoId=useId();
  const selectId=id??autoId;
  return <>
    {label&&<label className={styles.label} htmlFor={selectId}>{label}</label>}
    <select {...rest} id={selectId} className={[styles.select,className].filter(Boolean).join(" ")} value={value}
      onChange={event=>onChange(event.target.value)}>
      {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </>;
}
