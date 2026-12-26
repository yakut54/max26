import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./Button.tsx";
import { Heading } from "./Heading.tsx";
import styles from "./ConfirmDialog.module.css";

export type ConfirmDialogProps = {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<boolean>;
  onCancel: () => void;
};

export function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel }: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await onConfirm();
      if (!saved) onCancel();
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} role="alertdialog" aria-modal="true"
      aria-labelledby={id} aria-describedby={id + "-description"}
      className={styles.dialog}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onCancel();
      }}>
      <Heading id={id}>{title}</Heading>
      <div id={id + "-description"} className={styles.description}>{children}</div>
      <div className={styles.actions}>
        <Button disabled={busy} onClick={onCancel}>Отмена</Button>
        <Button variant="danger" loading={busy} onClick={confirm}>{confirmLabel}</Button>
      </div>
    </dialog>
  );
}
