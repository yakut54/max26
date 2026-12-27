import type { ReactNode } from "react";
import { Heading } from "./Heading.tsx";
import styles from "./CardHeader.module.css";

export type CardHeaderProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  image?: { src: string; alt: string };
  initial?: string;
  status?: ReactNode;
};

export function CardHeader({ title, subtitle, image, initial, status }: CardHeaderProps) {
  return (
    <div className={styles.header}>
      {image && (
        <a href={image.src} target="_blank" rel="noreferrer">
          <img className={styles.image} src={image.src} alt={image.alt} />
        </a>
      )}
      {!image && initial && <span aria-hidden="true" className={styles.initial}>{initial}</span>}
      <div className={styles.heading}>
        <Heading level={2} className={styles.title}>{title}</Heading>
        {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
        {status}
      </div>
    </div>
  );
}
