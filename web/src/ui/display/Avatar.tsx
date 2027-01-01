import { useEffect, useState } from "react";
import { avatarInitial } from "./avatar.ts";
import styles from "./Avatar.module.css";

export type AvatarSize = "sm" | "md" | "lg";
export type AvatarProps = {
  name: string;
  src?: string | null;
  alt?: string;
  size?: AvatarSize;
  className?: string;
};

// Shows a profile image or a letter placeholder when the image is missing.
export function Avatar({ name, src, alt, size = "md", className }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const label = alt ?? "Аватар " + name;
  const showImage = !!src && !failed;
  return <span className={[styles.avatar, styles[size], className].filter(Boolean).join(" ")}>
    {showImage
      ? <img className={styles.image} src={src} alt={label} onError={() => setFailed(true)} />
      : <span className={styles.placeholder} role="img" aria-label={label}>
          <span aria-hidden="true">{avatarInitial(name)}</span>
        </span>}
  </span>;
}
