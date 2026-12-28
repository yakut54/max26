import { useId, type ReactNode } from "react";
import styles from "./Field.module.css";

export type FieldProps = {
  label?: string;
  id?: string;
  children: (id: string) => ReactNode;
};

export function Field({ label, id, children }: FieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  return <div className={styles.field}>
    {label && <label htmlFor={controlId} className={styles.label}>{label}</label>}
    {children(controlId)}
  </div>;
}
