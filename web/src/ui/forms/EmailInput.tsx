import type { InputProps } from "./Input.tsx";
import { Input } from "./Input.tsx";

export function EmailInput(props: Omit<InputProps, "type">) {
  return <Input {...props} type="email" inputMode="email" autoComplete="email" />;
}
