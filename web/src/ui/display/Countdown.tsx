import { formatCountdown } from "../../lib/format.ts";

export type CountdownProps = {
  // Epoch ms to count down to; null disables the countdown.
  deadline:number|null;
  // Remaining ms while the process is paused: shown as is instead of ticking.
  frozen?:number|null;
  now:number;
  zero:string;
  empty?:string;
};

export function Countdown({deadline,frozen=null,now,zero,empty="—"}:CountdownProps) {
  return <>{!deadline?empty:formatCountdown(frozen??deadline-now,zero)}</>;
}
