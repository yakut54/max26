import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Button } from "../controls/Button.tsx";
import styles from "./SubmitButton.module.css";

export type SubmitButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> & {
  loading?: boolean;
  children: ReactNode;
};

export function SubmitButton({ children, loading = false, className, ...rest }: SubmitButtonProps) {
  return <Button {...rest} type="submit" variant="primary" loading={loading}
    className={[styles.submit, className].filter(Boolean).join(" ")}>{children}</Button>;
}
