import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { Icon } from "../display/Icon.tsx";
import styles from "./Checkbox.module.css";

export type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type"|"onChange"|"children"> & {
  children: ReactNode;
  ref?: Ref<HTMLInputElement>;
  onChange: (checked: boolean) => void;
};

export function Checkbox({ children, onChange, ...props }: CheckboxProps) {
  return <label className={styles.label}>
    <input {...props} type="checkbox" className={styles.input}
      onChange={event => onChange(event.currentTarget.checked)} />
    <span className={styles.box}><Icon name="check" size={15} /></span>
    {children}
  </label>;
}

export function Switch(props: CheckboxProps) {
  return <Checkbox {...props} role="switch" />;
}
