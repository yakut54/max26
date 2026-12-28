import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../controls/Button.tsx";
import { Heading } from "../display/Heading.tsx";
import styles from "./ConfirmDialog.module.css";

export type ConfirmDialogProps = {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  confirmVariant?: "danger" | "success";
  onConfirm: () => Promise<boolean>;
  onCancel: () => void;
};

type DialogProps = Pick<ConfirmDialogProps,"title"|"children"|"onCancel"> & {
  busy?: boolean;
  alert?: boolean;
};

export function Dialog({ title, children, onCancel, busy, alert }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} role={alert?"alertdialog":"dialog"} aria-modal="true"
      aria-labelledby={id} aria-describedby={alert?id+"-description":undefined}
      className={styles.dialog}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onCancel();
      }}>
      <Heading id={id}>{title}</Heading>
      <div id={id + "-description"} className={styles.description}>{children}</div>
    </dialog>
  );
}

export function ConfirmDialog({ title, children, confirmLabel, confirmVariant="danger", onConfirm, onCancel }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);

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
    <Dialog title={title} onCancel={onCancel} busy={busy} alert>
      {children}
      <div className={styles.actions}>
        <Button disabled={busy} onClick={onCancel}>Отмена</Button>
        <Button variant={confirmVariant} loading={busy} onClick={confirm}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}
