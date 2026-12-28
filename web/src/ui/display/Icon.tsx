import type { ReactNode, SVGProps } from "react";
import type { IconName } from "../types.ts";

const shapes:Record<IconName,ReactNode> = {
  "search":<><circle cx="11" cy="11" r="7"/><path d="m16.5 16.5 4.5 4.5"/></>,
  "eye":<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  "chevron-down":<path d="m6 9 6 6 6-6"/>,
  "close":<path d="M6 6l12 12M18 6 6 18"/>,
  "pause":<path d="M8 5v14M16 5v14" strokeWidth={3}/>,
  "play":<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>,
  "arrow-left":<path d="M19 12H5m7 7-7-7 7-7"/>,
  "arrow-right":<path d="M5 12h14m-7-7 7 7-7 7"/>,
  "arrow-down":<path d="M12 5v14m-7-7 7 7 7-7"/>,
  "upload":<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>,
  "check":<path d="m5 12.5 4.5 4.5L19 7.5"/>,
  "alert":<><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/></>,
  "info":<><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5h.01"/></>,
  "clock":<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></>,
  "calendar":<><rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M8 3.5v4M16 3.5v4M4 10.5h16"/></>,
  "minus":<path d="M5 12h14"/>
};

export type { IconName } from "../types.ts";
export type IconProps = Omit<SVGProps<SVGSVGElement>,"name"> & {name:IconName; size?:number};

// Inline SVG that follows the text color; hidden from assistive technology because labels carry the meaning.
export function Icon({name,size=16,...rest}:IconProps) {
  return <svg {...rest} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}
