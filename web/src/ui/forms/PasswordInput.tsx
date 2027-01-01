import { useState } from "react";
import type { InputProps } from "./Input.tsx";
import { Input } from "./Input.tsx";
import styles from "./PasswordInput.module.css";

export type PasswordInputProps = Omit<InputProps, "type" | "trailing"> & {
  autoComplete?: string;
};

export function PasswordInput({ autoComplete = "current-password", ...props }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return <Input
    {...props}
    type={visible ? "text" : "password"}
    autoComplete={autoComplete}
    trailing={<button type="button" className={styles.toggle} aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
      aria-pressed={visible} onClick={() => setVisible((current) => !current)}>{visible ? "Скрыть" : "Показать"}</button>}
  />;
}
