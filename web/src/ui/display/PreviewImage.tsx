import { useEffect, useState, type ImgHTMLAttributes } from "react";
import styles from "./PreviewImage.module.css";

export type PreviewImageProps = ImgHTMLAttributes<HTMLImageElement> & { alt: string; src: string };

function useBanner(src: string) {
  const [preview, setPreview] = useState<{ src: string; url: string }>();
  const versioned = /^\/banner\/[a-f0-9]{64}$/.test(src);
  useEffect(() => {
    if (!versioned) return;
    const controller = new AbortController();
    let url = "";
    const cache = location.hostname === "127.0.0.1" || location.hostname === "localhost" ? "force-cache" : "default";
    fetch(src, { cache, signal: controller.signal })
      .then(response => {
        if (!response.ok) throw Error("Баннер недоступен");
        return response.blob();
      })
      .then(blob => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPreview({ src, url });
      })
      .catch(() => {
        if (!controller.signal.aborted) setPreview({ src, url: src });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, versioned]);
  if (!versioned) return src;
  return preview?.src === src ? preview.url : undefined;
}

export function PreviewImage({ className, src, ...props }: PreviewImageProps) {
  const url = useBanner(src);
  return <img decoding="async" loading="lazy" {...props} src={url}
    className={[styles.image, className].filter(Boolean).join(" ")} />;
}
