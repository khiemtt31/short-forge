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
  const prompt = `Use my Videlity companion to work on episode ${episode.id}. First read the episode and channel resources. Help me refine the idea, verify the facts, and prepare detailed execution. Use Dreamina only through my separately authorized session and ask before spending credits. Report progress and return real outputs to Videlity.\n\n${brief}`;

  return (
    <Dialog
      title="Take the story to ChatGPT."
      description="Use your own ChatGPT Plus session, with the context you choose to share."
      onClose={onClose}
      wide
    >
      {dirty && (
        <div className="info-callout">
          <Save size={17} />
          <p>
            This preview includes unsaved edits. Save the episode before asking
            the companion to fetch it.
          </p>
        </div>
      )}
      <div className="handoff-steps">
        <div>
          <span>1</span>
          <p>Connect the Videlity companion from Channel &amp; settings.</p>
        </div>
        <div>
          <span>2</span>
          <p>Copy this brief, open ChatGPT, and select your companion.</p>
        </div>
        <div>
          <span>3</span>
          <p>
            Brainstorm or produce with Dreamina there. Ask the companion to
            report the result here.
          </p>
        </div>
      </div>
      <textarea
        className="brief-preview"
        aria-label="ChatGPT production handoff"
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
          className="button accent-button"
          href="https://chatgpt.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open ChatGPT <ExternalLink size={16} />
        </a>
      </div>
      <p className="field-hint">
        ChatGPT and Dreamina keep their own sign-in sessions. Videlity does not
        receive their passwords, cookies, or browser session.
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
