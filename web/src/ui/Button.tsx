import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./Button.module.css";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "outline" | "primary" | "success";
  size?: "sm" | "md";
  icon?: ReactNode;
  loading?: boolean;
};

export function Button({variant="outline",size="sm",icon,loading=false,type="button",className,disabled,children,...rest}:ButtonProps) {
  return <button {...rest} type={type} className={[styles.button,styles[variant],styles[size],className].filter(Boolean).join(" ")}
    disabled={disabled||loading} aria-busy={loading||undefined}>
    {loading?<span className={styles.spin} aria-hidden="true"/>:icon}
    {children}
  </button>;
}
