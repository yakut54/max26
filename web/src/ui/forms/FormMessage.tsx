import type { ReactNode } from "react";
import { Banner } from "../feedback/Banner.tsx";
import type { Tone } from "../types.ts";

export type FormMessageProps = { tone?: Tone; children?: ReactNode };

export function FormMessage({ tone = "danger", children }: FormMessageProps) {
  if (!children) return null;
  return <Banner tone={tone} role={tone === "danger" ? "alert" : "status"}>{children}</Banner>;
}
