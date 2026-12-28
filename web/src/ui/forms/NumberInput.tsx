import { useRef, type InputHTMLAttributes } from "react";
import { Field } from "./Field.tsx";
import { Icon } from "../display/Icon.tsx";
import styles from "./NumberInput.module.css";

export type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"|"type"|"value"> & {
  label: string;
  value: number | "";
  onChange: (value: number | "") => void;
  onStep?: (value: number) => void;
};

export function NumberInput({ label, value, onChange, onStep, id, min, max, disabled, ...props }: NumberInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const change = (direction: number) => {
    const field = input.current;
    if (!field) return;
    if (direction > 0) field.stepUp();
    else field.stepDown();
    if(onStep && field.value!=="") onStep(field.valueAsNumber);
    else onChange(field.value === "" ? "" : field.valueAsNumber);
  };
  return <Field label={label} id={id}>
    {controlId => <div className={styles.control}>
      <input {...props} ref={input} id={controlId} type="number" value={value} min={min} max={max}
        disabled={disabled} onChange={event => onChange(event.currentTarget.value === "" ? "" : event.currentTarget.valueAsNumber)} />
      <div className={styles.steps}>
        <button type="button" aria-label={"Увеличить · " + label}
          disabled={disabled || (value !== "" && max !== undefined && value >= Number(max))}
          onClick={() => change(1)}><Icon name="chevron-down" size={14} /></button>
        <button type="button" aria-label={"Уменьшить · " + label}
          disabled={disabled || (value !== "" && min !== undefined && value <= Number(min))}
          onClick={() => change(-1)}><Icon name="chevron-down" size={14} /></button>
      </div>
    </div>}
  </Field>;
}
