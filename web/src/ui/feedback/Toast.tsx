import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Banner } from "./Banner.tsx";
import { Button } from "../controls/Button.tsx";
import { Icon } from "../display/Icon.tsx";
import type { Tone } from "../types.ts";
import styles from "./Toast.module.css";

type Message = { id: number; text: string; tone: Tone; duration: number };
type Notify = (text: string, tone?: Tone, duration?: number) => () => void;
const ToastContext = createContext<Notify | null>(null);

export function useToast() {
  const notify = useContext(ToastContext);
  if (!notify) throw Error("ToastProvider is required");
  return notify;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const sequence = useRef(0);
  const dismiss = useCallback((id: number) => {
    setMessages(current => current.filter(item => item.id !== id));
  }, []);
  const notify = useCallback<Notify>((text, tone = "success", duration = tone === "danger" ? 9000 : 5000) => {
    const id = ++sequence.current;
    setMessages(current => [...current.filter(item => item.text !== text), { id, text, tone, duration }].slice(-3));
    return () => dismiss(id);
  }, [dismiss]);

  return <ToastContext.Provider value={notify}>
    {children}
    <div className={styles.queue} aria-label="Уведомления">
      {messages.map(item => <Toast key={item.id} item={item} dismiss={dismiss} />)}
    </div>
  </ToastContext.Provider>;
}

function Toast({ item, dismiss }: { item: Message; dismiss: (id: number) => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!item.duration || hovered || focused) return;
    const timer = setTimeout(() => dismiss(item.id), item.duration);
    return () => clearTimeout(timer);
  }, [item, dismiss, hovered, focused]);

  return <div className={styles.toast} onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
    <Banner tone={item.tone} role={item.tone === "danger" ? "alert" : "status"} className={styles.message}
      action={<Button variant="ghost" size="sm" aria-label="Закрыть уведомление"
        icon={<Icon name="close" />} onClick={() => dismiss(item.id)} />}>
      {item.text}
    </Banner>
  </div>;
}
