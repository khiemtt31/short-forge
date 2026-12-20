"use client";

import { Button, Input, Label, TextArea, TextField } from "@heroui/react";
import { Inbox, Info, LoaderCircle, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

export { Button };

export type Notify = (message: string, kind?: "success" | "error") => void;

type FieldProps = {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  multiline?: boolean;
  hint?: string;
  "data-tour"?: string;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">;

export function Field({
  label,
  value,
  onChange,
  multiline = false,
  hint,
  "data-tour": dataTour,
  ...props
}: FieldProps) {
  return (
    <TextField className="sf-field">
      <Label>{label}</Label>
      {multiline ? (
        <TextArea
          className="sf-input sf-textarea"
          data-tour={dataTour}
          value={String(value)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={props.placeholder}
          required={props.required}
          maxLength={props.maxLength}
          disabled={props.disabled}
          readOnly={props.readOnly}
          rows={4}
        />
      ) : (
        <Input
          {...props}
          data-tour={dataTour}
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
  const descriptionId = useId();
  const resolvedSize = size ?? (wide ? "wide" : "default");

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
    };
  }, []);

  const sizeClass =
    resolvedSize === "xl"
      ? "sf-dialog-xl"
      : resolvedSize === "wide"
        ? "sf-dialog-wide"
        : "";

  return (
    <dialog
      className={`sf-dialog ${sizeClass}`.trim()}
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-head">
        <div>
          <h2 id={titleId}>{title}</h2>
          {description && <p id={descriptionId}>{description}</p>}
        </div>
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Close dialog"
          isDisabled={busy}
          onPress={onClose}
        >
          <X size={19} aria-hidden="true" />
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
      <div className="empty-icon" aria-hidden="true">
        <Inbox size={27} strokeWidth={1.4} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function HelpTip({
  label,
  text,
}: {
  label?: string;
  text: string;
}) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className="sf-helptip"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="sf-helptip-trigger"
        aria-label={label || "More info"}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Info size={14} aria-hidden="true" />
      </button>
      {open && (
        <span id={tipId} role="tooltip" className="sf-helptip-bubble">
          {text}
        </span>
      )}
    </span>
  );
}

export function Tooltip({
  label,
  children,
  align = "center",
}: {
  label: string;
  children: ReactNode;
  align?: "left" | "center" | "right";
}) {
  return (
    <span className={`sf-tooltip sf-tooltip-${align}`}>
      {children}
      <span className="sf-tooltip-bubble" role="presentation">
        {label}
      </span>
    </span>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  info,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  info?: string;
  action?: ReactNode;
}) {
  return (
    <div className="section-heading">
      <div className="section-heading-main">
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <div className="heading-with-tip">
          <h2>{title}</h2>
          {info && <HelpTip label={`About ${title}`} text={info} />}
        </div>
        {description && <p>{description}</p>}
      </div>
      {action && <div className="section-heading-actions">{action}</div>}
    </div>
  );
}

export function humanize(value: string) {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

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
      <i aria-hidden="true" />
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
    <div className="loading-state" role="status" aria-live="polite">
      <LoaderCircle className="spin" size={28} aria-hidden="true" />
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
      "Clipboard access is unavailable. Select and copy the text manually.",
      "error",
    );
  }
}
