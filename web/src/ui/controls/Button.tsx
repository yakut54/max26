import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Spinner } from "../feedback/Spinner.tsx";
import type { ButtonSize, ButtonVariant } from "../types.ts";
import styles from "./Button.module.css";

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  iconRight?: ReactNode;
  // Replaces the leading icon with a spinner and blocks further clicks until the action settles.
  loading?: boolean;
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  loading = false,
  type = "button",
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={[
        styles.button,
        styles[variant],
        styles[size],
        !children && styles.iconOnly,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? <Spinner /> : icon}
      {children}
      {!loading && iconRight}
    </button>
  );
}
