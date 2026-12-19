"use client";

import { Copy, ExternalLink, Save } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  buildProductionBrief,
  episodeSchema,
  type Episode,
  type Workspace,
} from "@/lib/domain";
import {
  Button,
  Dialog,
  ErrorMessage,
  Field,
  copyText,
  errorText,
  type Notify,
} from "./ui";

export function BriefDialog({
  episode,
  workspace,
  dirty,
  notify,
  onClose,
}: {
  episode: Episode;
  workspace: Workspace;
  dirty: boolean;
  notify: Notify;
  onClose: () => void;
}) {
  const brief = buildProductionBrief(episode, workspace);
  const prompt = `Review this Videlity production brief for episode ${episode.id}. Help refine the concept, verify sources, and prepare final Google Flow / Veo shots and Google Flow Music cues.\n\n${brief}`;

  return (
    <Dialog
      title="Google Flow & Gemini handoff"
      description="Copy this brief into Google Gemini or use its shots directly in Google Flow and Flow Music."
      onClose={onClose}
      wide
    >
      {dirty && (
        <div className="info-callout">
          <Save size={17} />
          <p>
            This preview includes unsaved edits. Save the episode to keep your
            workspace in sync.
          </p>
        </div>
      )}
      <div className="handoff-steps">
        <div>
          <span>1</span>
          <p>Copy this brief below.</p>
        </div>
        <div>
          <span>2</span>
          <p>Refine scripts in Gemini or generate shots in Google Flow.</p>
        </div>
        <div>
          <span>3</span>
          <p>
            Save finished MP4/audio takes back into Videlity and assemble your
            rough cut.
          </p>
        </div>
      </div>
      <textarea
        className="brief-preview"
        aria-label="Google Flow production handoff"
        readOnly
        value={prompt}
        rows={14}
      />
      <div className="dialog-actions">
        <Button
          variant="secondary"
          onPress={() => {
            void copyText(prompt, notify);
          }}
        >
          <Copy size={16} /> Copy complete handoff
        </Button>
        <a
          className="button button-secondary"
          href="https://gemini.google.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open Gemini <ExternalLink size={16} />
        </a>
        <a
          className="button accent-button"
          href="https://flow.google"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open Google Flow <ExternalLink size={16} />
        </a>
      </div>
      <p className="field-hint">
        Google Flow, Flow Music, and Gemini keep their own sign-in sessions.
        Videlity never accesses passwords, cookies, or consumer session tokens.
      </p>
    </Dialog>
  );
}

export function SaveTemplateDialog({
  episode,
  notify,
  onClose,
}: {
  episode: Episode;
  notify: Notify;
  onClose: () => void;
}) {
  const { workspace, updateWorkspace, isSaving } = useStudio();
  const [name, setName] = useState(`${episode.title} template`);
  const [description, setDescription] = useState("");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (isSaving) return;
    if (dirty && !window.confirm("Discard unsaved template details?")) return;
    onClose();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = episodeSchema.safeParse(episode);
    if (!parsed.success) {
      setError("Save a valid episode before creating its template.");
      return;
    }
    try {
      await updateWorkspace({
        ...workspace,
        templates: [
          {
            id: crypto.randomUUID(),
            name: name.trim(),
            description,
            episode: parsed.data,
          },
          ...workspace.templates,
        ],
      });
      notify("Template saved.");
      onClose();
    } catch (cause) {
      setError(errorText(cause));
    }
  };

  return (
    <Dialog
      title="Bottle the good formula."
      description="Keep this episode’s structure, prompts, and creative direction for the next idea."
      onClose={close}
      busy={isSaving}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          void handleSubmit(event);
        }}
      >
        <Field
          label="Template name"
          value={name}
          onChange={(value) => {
            setName(value);
            setDirty(true);
          }}
          required
          maxLength={100}
        />
        <Field
          label="Description"
          value={description}
          onChange={(value) => {
            setDescription(value);
            setDirty(true);
          }}
          maxLength={500}
        />
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" isDisabled={isSaving} onPress={close}>
            Cancel
          </Button>
          <Button type="submit" className="accent-button" isDisabled={isSaving}>
            Save template
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
