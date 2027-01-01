import { useId, type ReactNode } from "react";
import styles from "./FormField.module.css";

export type FormFieldProps = {
  label: string;
  id?: string;
  hint?: string;
  error?: string;
  children: (id: string, describedBy?: string) => ReactNode;
};

export function FormField({ label, id, hint, error, children }: FormFieldProps) {
  const generated = useId();
  const controlId = id ?? generated;
  const errorId = error ? controlId + "-error" : undefined;
  return <div className={styles.field}>
    <label htmlFor={controlId} className={styles.label}>{label}</label>
    {children(controlId, errorId)}
    {hint && <p className={styles.hint}>{hint}</p>}
    {error && <p id={errorId} className={styles.error} role="alert">{error}</p>}
  </div>;
}
