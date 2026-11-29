"use client";

import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { X, Inbox, LoaderCircle } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
  type InputHTMLAttributes,
} from "react";

export { Button };
export function Field({
  label,
  value,
  onChange,
  multiline = false,
  hint,
  ...props
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  multiline?: boolean;
  hint?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <TextField className="sf-field">
      <Label>{label}</Label>
      {multiline ? (
        <TextArea
          className="sf-input sf-textarea"
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={props.placeholder}
          required={props.required}
          maxLength={props.maxLength}
          rows={4}
        />
      ) : (
        <Input
          {...props}
          className="sf-input"
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint && <span className="field-hint">{hint}</span>}
    </TextField>
  );
}
export function SelectField({
  label,
  value,
  onChange,
  children,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="sf-field">
      <label htmlFor={id}>{label}</label>
      <select
        className="sf-input"
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
    </div>
  );
}
export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="sf-checkbox">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
export function Dialog({
  title,
  description,
  onClose,
  children,
  wide = false,
  size,
  busy = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  size?: "default" | "wide" | "xl";
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const resolvedSize = size ?? (wide ? "wide" : "default");
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);
  return (
    <dialog
      className={`sf-dialog ${resolvedSize === "xl" ? "sf-dialog-xl" : resolvedSize === "wide" ? "sf-dialog-wide" : ""}`}
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Close dialog"
          isDisabled={busy}
          onPress={onClose}
        >
          <X size={19} />
        </Button>
      </div>
      {children}
    </dialog>
  );
}
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Inbox size={27} strokeWidth={1.4} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export const humanize = (value: string) =>
  value.replaceAll("_", " ").replace(/\b\w/g, (value) => value.toUpperCase());
export function formatDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const rounded = Math.round(seconds * 10) / 10;
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const remainder = Math.round((rounded % 60) * 10) / 10;
  const tail = Number.isInteger(remainder)
    ? String(remainder).padStart(2, "0")
    : remainder.toFixed(1).padStart(4, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${tail}`
    : `${minutes}:${tail}`;
}
export function formatMs(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return "—";
  return formatDuration(ms / 1000);
}
export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
export function Status({ value }: { value: string }) {
  return (
    <span className={`status status-${value}`}>
      <i />
      {humanize(value)}
    </span>
  );
}
export function Loading({
  label = "Opening your studio…",
}: {
  label?: string;
}) {
  return (
    <div className="loading-state">
      <LoaderCircle className="spin" size={28} />
      <p>{label}</p>
    </div>
  );
}
export function ErrorMessage({ error }: { error: string }) {
  return (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
}
export type Notify = (message: string, kind?: "success" | "error") => void;
export function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
export function downloadJson(value: unknown, filename: string) {
  downloadBlob(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    filename,
  );
}
export function downloadText(
  content: string,
  filename: string,
  mimeType = "text/plain;charset=utf-8",
) {
  downloadBlob(new Blob([content], { type: mimeType }), filename);
}
export async function copyText(value: string, notify: Notify) {
  try {
    await navigator.clipboard.writeText(value);
    notify("Copied to clipboard.");
  } catch {
    notify(
      "Clipboard access is unavailable. Select and copy the text from the brief preview.",
      "error",
    );
  }
}
