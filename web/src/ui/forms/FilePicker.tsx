import { useEffect, useId, useRef, useState, type DragEvent, type InputHTMLAttributes } from "react";
import { Button } from "../controls/Button.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "../display/Icon.tsx";
import { fileError, formatSize } from "./file-validation.ts";
import styles from "./FilePicker.module.css";

export type FilePickerProps = Pick<InputHTMLAttributes<HTMLInputElement>, "id" | "accept" | "disabled" | "required" | "name"> & {
  label: string;
  hint?: string;
  maxBytes?: number;
  emptyText?: string;
  onChange?: (file: File | null) => void;
  onFiles?: (files: File[]) => void;
  maxFiles?: number;
  onChecking?: (checking: boolean) => void;
  validate?: (file: File) => Promise<string | undefined>;
};

export function FilePicker({
  label, hint, maxBytes, emptyText, onChange, onFiles, maxFiles, onChecking, validate, id, accept, disabled, required, name,
}: FilePickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const sequence = useRef(0);
  const messageId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const prevent = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    const reset = () => setDragging(false);
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    window.addEventListener("drop", reset);
    window.addEventListener("blur", reset);
    return () => {
      sequence.current++;
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
      window.removeEventListener("drop", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);

  const choose = async (files: File[]) => {
    const field = input.current;
    if (!field || field.matches(":disabled")) return;
    const request = ++sequence.current;
    setError("");
    setChecking(true);
    onChecking?.(true);
    field.setCustomValidity("Дождитесь проверки файла.");
    let issue = onFiles && maxFiles !== undefined && files.length > maxFiles
      ? "Можно добавить ещё " + maxFiles + " файлов." : undefined;
    for (const candidate of onFiles ? files : [files[0]]) {
      if (issue) break;
      issue = fileError(onFiles ? [candidate] : files, accept, maxBytes);
      if (!issue && validate) {
        try {
          issue = await validate(candidate);
        } catch {
          issue = "Не удалось прочитать файл.";
        }
      }
    }
    if (request !== sequence.current) return;
    setChecking(false);
    onChecking?.(false);
    field.setCustomValidity("");
    if (onFiles) {
      field.value = "";
      if (issue) setError(issue);
      else onFiles(files);
      return;
    }
    const selected = issue ? file : files[0];
    const transfer = new DataTransfer();
    if (selected) transfer.items.add(selected);
    field.files = transfer.files;
    if (issue) {
      setError(issue);
      return;
    }
    setFile(selected);
    onChange?.(selected);
  };

  const remove = () => {
    sequence.current++;
    setFile(null);
    setError("");
    setChecking(false);
    if (input.current) {
      input.current.value = "";
      input.current.setCustomValidity("");
      input.current.focus();
    }
    onChange?.(null);
  };

  const drag = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    const active = !input.current?.matches(":disabled");
    event.dataTransfer.dropEffect = active ? "copy" : "none";
    setDragging(active);
  };

  return <Field label={label} id={id}>
    {controlId => <>
      <div ref={zone} className={styles.zone} data-dragging={dragging} data-invalid={!!error}
        onDragEnter={drag} onDragOver={drag}
        onDragLeave={event => {
          if (!zone.current?.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length) void choose(Array.from(event.dataTransfer.files));
        }}>
        <input ref={input} type="file" multiple={!!onFiles} id={controlId} name={name} accept={accept} required={required}
          disabled={disabled} className={styles.input} aria-describedby={messageId}
          aria-invalid={!!error} aria-busy={checking}
          onChange={event => {
            const files = Array.from(event.currentTarget.files ?? []);
            if (files.length) void choose(files);
          }} />
        <Icon name={file && !dragging ? "check" : "upload"} size={24} className={styles.icon} />
        <span className={styles.action}>{onFiles ? "Добавить файлы" : file || emptyText ? "Заменить файл" : "Выбрать файл"}</span>
        <span className={styles.instructions}>{dragging ? (onFiles ? "Отпустите файлы здесь" : "Отпустите файл здесь") : "или перетащите сюда"}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </div>
      <div id={messageId} className={styles.status}>
        <span role="status" className={styles.name}>
          {checking ? "Проверяем файл…" : file ? file.name + " · " + formatSize(file.size) : emptyText}
        </span>
        {file && <Button size="sm" variant="ghost" disabled={disabled} onClick={remove}>Убрать</Button>}
        {error && <span role="alert" className={styles.error}>{error}</span>}
      </div>
    </>}
  </Field>;
}
