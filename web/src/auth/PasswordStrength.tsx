import { passwordStrength } from "./password-strength.ts";
import styles from "./PasswordStrength.module.css";

export function PasswordStrength({ password }: { password: string }) {
  if (!password) return null;
  const strength = passwordStrength(password);
  return <p className={styles.root} data-tone={strength.tone} aria-live="polite">
    <span className={styles.bar} aria-hidden="true"><span className={styles.fill} data-score={strength.score} /></span>
    <span>{strength.label}</span>
  </p>;
}
