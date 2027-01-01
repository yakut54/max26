import type { ReactNode } from "react";
import styles from "./auth.module.css";

export function AuthLayout({ title, children }: { title: string; children: ReactNode }) {
  return <main className={styles.main}>
    <section className={styles.card}>
      <div className={styles.brand}><strong>max26</strong><span>MAX · Y</span></div>
      <h1 className={styles.title}>{title}</h1>
      {children}
    </section>
  </main>;
}
