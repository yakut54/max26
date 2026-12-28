import { useId } from "react";
import styles from "./RadioGroup.module.css";

export type RadioGroupProps = {
  label: string;
  options: {value:string; label:string}[];
  value: string;
  onChange: (value:string) => void;
};

export function RadioGroup({label,options,value,onChange}:RadioGroupProps) {
  const name=useId();
  return (
    <div role="radiogroup" aria-label={label} className={styles.group}>
      {options.map(option=>(
        <label key={option.value} className={styles.option}>
          <input type="radio" name={name} value={option.value} checked={value===option.value}
            onChange={()=>onChange(option.value)} />
          <span aria-hidden="true" className={styles.circle} />
          {option.label}
        </label>
      ))}
    </div>
  );
}
