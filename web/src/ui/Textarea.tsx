import type { TextareaHTMLAttributes } from "react";
import { Field } from "./Field.tsx";
import styles from "./Textarea.module.css";

export type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "onChange"> & {
  label?: string;
  onChange: (value: string) => void;
};

export function Textarea({ label, id, className, onChange, ...props }: TextareaProps) {
  return <Field label={label} id={id}>
    {controlId => <textarea {...props} id={controlId}
      className={[styles.control, className].filter(Boolean).join(" ")}
      onChange={event => onChange(event.currentTarget.value)} />}
  </Field>;
}
