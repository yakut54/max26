// Visual variants shared by components and page logic without pulling JSX modules into pure code.
export type BadgeVariant = "success" | "info" | "warning" | "danger" | "neutral";
export type StatusTone = BadgeVariant;
export type Tone = "success" | "info" | "warning" | "danger";
export type ButtonVariant = "primary" | "success" | "secondary" | "ghost" | "plain" | "danger";
export type ButtonSize = "sm" | "md";
export type IconName =
  | "search" | "eye" | "chevron-down" | "close" | "pause" | "play" | "upload"
  | "arrow-left" | "arrow-right" | "arrow-down" | "check" | "alert" | "info" | "clock" | "calendar" | "minus";
