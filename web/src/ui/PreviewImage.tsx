import type { ImgHTMLAttributes } from "react";
import styles from "./PreviewImage.module.css";

export type PreviewImageProps = ImgHTMLAttributes<HTMLImageElement> & { alt: string; src: string };

export function PreviewImage({ className, ...props }: PreviewImageProps) {
  return <img {...props} className={[styles.image, className].filter(Boolean).join(" ")} />;
}
