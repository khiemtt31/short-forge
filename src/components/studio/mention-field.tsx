"use client";

import { AtSign } from "lucide-react";
import {
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import {
  collectMentionableSources,
  extractPromptMentions,
  type MentionSource,
  type Workspace,
} from "@/lib/domain";
import { HelpTip } from "./ui";

type TriggerState = {
  start: number;
  end: number;
  query: string;
};

function detectMentionTrigger(
  text: string,
  caret: number,
): TriggerState | null {
  if (caret < 1 || caret > text.length) return null;
  const before = text.slice(0, caret);
  const atIndex = before.lastIndexOf("@");
  if (atIndex === -1) return null;
  if (atIndex > 0 && !/[\s([,]/.test(before[atIndex - 1])) {
    return null;
  }
  const query = before.slice(atIndex + 1);
  if (query.length > 60 || /[\r\n\]]/.test(query)) {
    return null;
  }
  return { start: atIndex, end: caret, query };
}

export function MentionField({
  label,
  value,
  workspace,
  onChange,
  placeholder,
  maxLength = 30000,
  rows = 4,
  hint,
  info,
  infoLabel,
  "data-tour": dataTour,
}: {
  label: string;
  value: string;
  workspace: Workspace;
  onChange: (next: string) => void;
  placeholder?: string;
  maxLength?: number;
  rows?: number;
  hint?: string;
  info?: string;
  infoLabel?: string;
  "data-tour"?: string;
}) {
  const inputId = useId();
  const listboxId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [trigger, setTrigger] = useState<TriggerState | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const allSources = useMemo(
    () => collectMentionableSources(workspace),
    [workspace],
  );

  const matches = useMemo(() => {
    if (!trigger) return [];
    const needle = trigger.query.trim().toLowerCase();
    if (!needle) return allSources.slice(0, 8);
    return allSources
      .filter((source) =>
        `${source.label} ${source.categoryLabel} ${source.detail}`
          .toLowerCase()
          .includes(needle),
      )
      .slice(0, 8);
  }, [allSources, trigger]);

  const matchedPills = useMemo(
    () => extractPromptMentions(value, workspace),
    [value, workspace],
  );

  const insertMention = (source: MentionSource) => {
    if (!trigger) return;
    const token = `@[${source.label}] `;
    const next = `${value.slice(0, trigger.start)}${token}${value.slice(trigger.end)}`;
    onChange(next.slice(0, maxLength));
    const nextCaret = Math.min(maxLength, trigger.start + token.length);
    setTrigger(null);
    setActiveIndex(0);
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const syncTrigger = (nextValue: string, caret: number | null) => {
    if (caret === null) {
      setTrigger(null);
      return;
    }
    const nextTrigger = detectMentionTrigger(nextValue, caret);
    setTrigger(nextTrigger);
    setActiveIndex(0);
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value;
    onChange(nextValue);
    syncTrigger(nextValue, event.target.selectionStart);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!trigger) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setTrigger(null);
      return;
    }
    if (!matches.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % matches.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      const target = matches[Math.min(activeIndex, matches.length - 1)];
      if (target) insertMention(target);
    }
  };

  const safeActiveIndex =
    matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : -1;

  return (
    <div className="sf-field sf-mention-wrap">
      <div className="sf-mention-label-row">
        <span className="sf-label-with-tip">
          <label htmlFor={inputId}>{label}</label>
          {info && <HelpTip label={infoLabel || `About ${label}`} text={info} />}
        </span>
        <span className="sf-mention-hint" aria-hidden="true">
          <AtSign size={11} /> tag sources
        </span>
      </div>
      <textarea
        ref={textareaRef}
        id={inputId}
        data-tour={dataTour}
        className="sf-input sf-textarea"
        value={value}
        maxLength={maxLength}
        rows={rows}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={Boolean(trigger)}
        aria-controls={trigger ? listboxId : undefined}
        aria-activedescendant={
          trigger && safeActiveIndex >= 0
            ? `${listboxId}-opt-${safeActiveIndex}`
            : undefined
        }
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onClick={(event) =>
          syncTrigger(value, event.currentTarget.selectionStart)
        }
        onBlur={() => {
          window.setTimeout(() => setTrigger(null), 120);
        }}
      />

      {trigger && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`Tag reusable source in ${label}`}
          className="sf-mention-menu"
        >
          {matches.length > 0 ? (
            matches.map((source, index) => (
              <button
                key={source.id}
                id={`${listboxId}-opt-${index}`}
                type="button"
                role="option"
                aria-selected={index === safeActiveIndex}
                className={`sf-mention-option ${index === safeActiveIndex ? "active" : ""}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  insertMention(source);
                }}
              >
                <span className="sf-mention-opt-top">
                  <strong>@{source.label}</strong>
                  <span className="sf-mention-cat">{source.categoryLabel}</span>
                </span>
                {source.detail && (
                  <small className="sf-mention-detail">{source.detail}</small>
                )}
              </button>
            ))
          ) : (
            <div className="sf-mention-empty">
              {allSources.length === 0
                ? "No reusable sources yet. Add Models, Backgrounds, Actions, Voices, or Music in Resources or Characters."
                : `No reusable sources matching “@${trigger.query}”.`}
            </div>
          )}
        </div>
      )}

      {matchedPills.length > 0 && (
        <div className="sf-mention-tags" aria-label="Tagged reusable sources">
          {matchedPills.map((source) => (
            <span
              key={source.id}
              className="sf-mention-pill"
              title={source.detail || source.categoryLabel}
            >
              <strong>@{source.label}</strong>
              <span>{source.categoryLabel}</span>
            </span>
          ))}
        </div>
      )}

      {hint && <span className="field-hint">{hint}</span>}
    </div>
  );
}
