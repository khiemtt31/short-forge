"use client";

import {
  Check,
  Copy,
  ExternalLink,
  Plus,
  Scissors,
  Trash2,
  Trophy,
  Video,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  aiTakeSchema,
  appendMentionContext,
  buildGoogleFlowPromptPack,
  type AiProvider,
  type AiScene,
  type AiTake,
  type Episode,
  type Resource,
  type Workspace,
} from "@/lib/domain";
import {
  removeItemWithConfirm,
  toggleIdInList,
  updateItemById,
} from "./list-utils";
import { MentionField } from "./mention-field";
import {
  Button,
  Checkbox,
  ErrorMessage,
  Field,
  SectionHeading,
  SelectField,
  Tooltip,
  copyText,
  errorText,
  humanize,
  type Notify,
} from "./ui";

const activeAiProviders = ["google_flow_veo", "gemini_api"] as const;

const aiProviderLabels: Record<AiProvider, string> = {
  dreamina: "Legacy imported scene",
  google_flow_veo: "Google Flow / Veo (Browser)",
  gemini_api: "Gemini Veo API (BYO key)",
};

type TakeDraft = {
  label: string;
  provider: AiProvider;
  resourceId: string;
  localRelativePath: string;
  externalUrl: string;
  notes: string;
};

type VeoBanner = {
  kind: "info" | "error";
  text: string;
  operationName?: string;
};

function emptyTakeDraft(provider: AiProvider, count: number): TakeDraft {
  return {
    label: `Take ${count + 1}`,
    provider,
    resourceId: "",
    localRelativePath: "",
    externalUrl: "",
    notes: "",
  };
}

function buildVeoTake(
  label: string,
  outputUrl: string,
  notes: string,
): AiTake | null {
  const parsed = aiTakeSchema.safeParse({
    id: crypto.randomUUID(),
    label,
    provider: "gemini_api",
    externalUrl: outputUrl,
    notes,
    createdAt: new Date().toISOString(),
  });
  return parsed.success ? parsed.data : null;
}

export function AiScenesSection({
  episode,
  workspace,
  notify,
  onChange,
  onSendTakeToRoughCut,
}: {
  episode: Episode;
  workspace: Workspace;
  notify: Notify;
  onChange: (scenes: AiScene[]) => void;
  onSendTakeToRoughCut: (take: AiTake, scene: AiScene) => void;
}) {
  const scenes = episode.aiScenes ?? [];
  const [openTakeSceneId, setOpenTakeSceneId] = useState<string | null>(null);
  const [takeDraft, setTakeDraft] = useState<TakeDraft>(() =>
    emptyTakeDraft("google_flow_veo", 0),
  );
  const [takeError, setTakeError] = useState("");
  const [veoBusyId, setVeoBusyId] = useState<string | null>(null);
  const [veoStatus, setVeoStatus] = useState<Record<string, VeoBanner>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const addAiScene = () => {
    const next: AiScene = {
      id: crypto.randomUUID(),
      label: `AI Scene ${scenes.length + 1}`,
      provider: "google_flow_veo",
      prompt: "",
      targetDurationSec: 8,
      referenceResourceIds: [],
      takes: [],
    };
    onChange([...scenes, next]);
  };

  const updateAiScene = (id: string, patch: Partial<AiScene>) =>
    onChange(updateItemById(scenes, id, patch));

  const removeAiScene = (scene: AiScene) => {
    const hasDetails = Boolean(
      scene.prompt.trim() ||
        scene.takes.length > 0 ||
        scene.negativePrompt?.trim(),
    );
    const next = removeItemWithConfirm(
      scenes,
      scene.id,
      hasDetails &&
        `Remove AI scene “${scene.label}” and its ${scene.takes.length} take(s)?`,
    );
    if (next) onChange(next);
  };

  const submitTake = (scene: AiScene) => {
    setTakeError("");
    const candidate: AiTake = {
      id: crypto.randomUUID(),
      label: takeDraft.label.trim(),
      provider: takeDraft.provider,
      ...(takeDraft.resourceId ? { resourceId: takeDraft.resourceId } : {}),
      ...(takeDraft.localRelativePath.trim()
        ? { localRelativePath: takeDraft.localRelativePath.trim() }
        : {}),
      ...(takeDraft.externalUrl.trim()
        ? { externalUrl: takeDraft.externalUrl.trim() }
        : {}),
      notes: takeDraft.notes.trim(),
      createdAt: new Date().toISOString(),
    };
    const parsed = aiTakeSchema.safeParse(candidate);
    if (!parsed.success) {
      setTakeError(parsed.error.issues.map((issue) => issue.message).join(" "));
      return;
    }
    updateAiScene(scene.id, {
      takes: [...scene.takes, parsed.data],
      winningTakeId: scene.winningTakeId ?? parsed.data.id,
    });
    setOpenTakeSceneId(null);
    notify(`Logged take “${parsed.data.label}” on ${scene.label}.`);
  };

  const removeTake = (scene: AiScene, take: AiTake) => {
    const hasDetails = Boolean(
      take.notes.trim() ||
        take.resourceId ||
        take.localRelativePath ||
        take.externalUrl,
    );
    const nextTakes = removeItemWithConfirm(
      scene.takes,
      take.id,
      hasDetails && `Remove take “${take.label}” from ${scene.label}?`,
    );
    if (!nextTakes) return;
    updateAiScene(scene.id, {
      takes: nextTakes,
      winningTakeId:
        scene.winningTakeId === take.id ? undefined : scene.winningTakeId,
    });
  };

  const setSceneVeoStatus = (sceneId: string, banner: VeoBanner) => {
    if (!mountedRef.current) return;
    setVeoStatus((prev) => ({ ...prev, [sceneId]: banner }));
  };

  const callGeminiVeoApi = async (scene: AiScene) => {
    if (!scene.prompt.trim()) {
      const msg = "Write a scene prompt before calling Gemini Veo API.";
      setSceneVeoStatus(scene.id, { kind: "error", text: msg });
      notify(msg, "error");
      return;
    }

    setVeoBusyId(scene.id);
    setVeoStatus((prev) => {
      const rest = { ...prev };
      delete rest[scene.id];
      return rest;
    });

    const rawCombinedPrompt = scene.negativePrompt?.trim()
      ? `${scene.prompt.trim()}\nAvoid: ${scene.negativePrompt.trim()}`
      : scene.prompt.trim();
    const combinedPrompt = appendMentionContext(
      rawCombinedPrompt,
      workspace,
      30000,
    );
    const durationSeconds = Math.min(
      8,
      Math.max(5, Math.round(scene.targetDurationSec ?? 8)),
    );

    try {
      const response = await fetch("/api/ai/veo", {
        method: "POST",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          episodeId: episode.id,
          sceneId: scene.id,
          prompt: combinedPrompt,
          aspectRatio: episode.aspectRatio,
          durationSeconds,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        configured?: boolean;
        error?: string;
        message?: string;
        operationName?: string;
        operationId?: string;
        model?: string;
        outputUrl?: string;
      };

      if (!response.ok || payload.configured === false) {
        const msg =
          payload.error ||
          payload.message ||
          (response.status === 404
            ? "Gemini Veo API route is not enabled on this deployment. Use Copy Google Flow / Veo prompt pack in your authorized Google Flow session."
            : `Gemini Veo API unavailable (${response.status}).`);
        setSceneVeoStatus(scene.id, { kind: "error", text: msg });
        notify(msg, "error");
        return;
      }

      const opId = payload.operationName || payload.operationId;
      const msg =
        payload.message ||
        (opId
          ? `Submitted ${payload.model || "Gemini Veo"} operation (${durationSeconds}s ${episode.aspectRatio}): ${opId}`
          : "Gemini Veo API request submitted.");

      if (payload.outputUrl) {
        const take = buildVeoTake(
          `Gemini Veo ${scene.takes.length + 1}`,
          payload.outputUrl,
          msg,
        );
        if (take) {
          updateAiScene(scene.id, {
            takes: [...scene.takes, take],
            winningTakeId: scene.winningTakeId ?? take.id,
          });
        }
        setSceneVeoStatus(scene.id, { kind: "info", text: msg });
      } else {
        setSceneVeoStatus(scene.id, {
          kind: "info",
          text: msg,
          ...(opId ? { operationName: opId } : {}),
        });
      }
      notify(msg);
    } catch (cause) {
      const msg = errorText(cause);
      setSceneVeoStatus(scene.id, { kind: "error", text: msg });
      notify(msg, "error");
    } finally {
      if (mountedRef.current) setVeoBusyId(null);
    }
  };

  const checkGeminiVeoStatus = async (scene: AiScene, operationName: string) => {
    if (!operationName.trim()) return;
    setVeoBusyId(scene.id);
    try {
      const response = await fetch(
        `/api/ai/veo?operationName=${encodeURIComponent(operationName)}`,
        {
          cache: "no-store",
          credentials: "same-origin",
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        done?: boolean;
        status?: "running" | "completed" | "failed";
        outputUrl?: string;
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        const msg =
          payload.error ||
          payload.message ||
          `Could not check Veo status (${response.status}).`;
        setSceneVeoStatus(scene.id, {
          kind: "error",
          text: msg,
          ...(response.status !== 400 && response.status !== 404
            ? { operationName }
            : {}),
        });
        notify(msg, "error");
        return;
      }

      if (payload.status === "failed" || payload.error) {
        const msg = payload.error || "Gemini Veo generation failed.";
        setSceneVeoStatus(scene.id, { kind: "error", text: msg });
        notify(msg, "error");
        return;
      }

      if (payload.done && payload.outputUrl) {
        const msg = `Veo generation completed and logged take: ${payload.outputUrl}`;
        const take = buildVeoTake(
          `Gemini Veo ${scene.takes.length + 1}`,
          payload.outputUrl,
          `Completed operation ${operationName}`,
        );
        if (take) {
          updateAiScene(scene.id, {
            takes: [...scene.takes, take],
            winningTakeId: scene.winningTakeId ?? take.id,
          });
        }
        setSceneVeoStatus(scene.id, { kind: "info", text: msg });
        notify("Veo take completed and added to scene.");
        return;
      }

      if (payload.done) {
        const msg =
          "Veo operation completed, but Google returned no downloadable video URI.";
        setSceneVeoStatus(scene.id, { kind: "info", text: msg });
        notify(msg);
        return;
      }

      const msg = `Veo operation still running (${operationName}). Check again shortly.`;
      setSceneVeoStatus(scene.id, { kind: "info", text: msg, operationName });
      notify(msg);
    } catch (cause) {
      const msg = errorText(cause);
      setSceneVeoStatus(scene.id, { kind: "error", text: msg, operationName });
      notify(msg, "error");
    } finally {
      if (mountedRef.current) setVeoBusyId(null);
    }
  };

  return (
    <div className="form-section ai-takes">
      <SectionHeading
        title="Scenes"
        info="Plan scenes for your authorized Google Flow / Veo session (flow.google) or optional server-side GEMINI_API_KEY, and compare takes."
        action={
          <div className="button-row single-row-actions">
            <Tooltip label="Open Google Flow">
              <a
                className="button button-sm button-ghost icon-action-btn"
                href="https://flow.google"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open Google Flow"
              >
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </Tooltip>
            <Tooltip label="Copy prompt pack" align="right">
              <Button
                variant="ghost"
                size="sm"
                isIconOnly
                data-tour="copy-flow-pack"
                aria-label="Copy Google Flow / Veo prompt pack"
                onPress={() => {
                  void copyText(
                    buildGoogleFlowPromptPack(episode, workspace),
                    notify,
                  );
                }}
              >
                <Copy size={15} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Add AI scene"
              isDisabled={scenes.length >= 200}
              onPress={addAiScene}
            >
              <Plus size={14} aria-hidden="true" /> Add
            </Button>
          </div>
        }
      />

      {!scenes.length ? (
        <div className="inline-empty-action">
          <Button
            variant="ghost"
            size="sm"
            isDisabled={scenes.length >= 200}
            onPress={addAiScene}
          >
            <Plus size={15} aria-hidden="true" /> Add scene
          </Button>
        </div>
      ) : (
        <div className="ai-scene-list">
          {scenes.map((scene, index) => (
            <AiSceneCard
              key={scene.id}
              scene={scene}
              index={index}
              aspectRatio={episode.aspectRatio}
              workspace={workspace}
              resources={workspace.resources}
              statusBanner={veoStatus[scene.id]}
              isVeoBusy={veoBusyId === scene.id}
              isTakeFormOpen={openTakeSceneId === scene.id}
              takeDraft={takeDraft}
              takeError={takeError}
              notify={notify}
              onUpdate={(patch) => updateAiScene(scene.id, patch)}
              onRemove={() => removeAiScene(scene)}
              onGenerateVeo={() => {
                void callGeminiVeoApi(scene);
              }}
              onCheckVeoStatus={(operationName) => {
                void checkGeminiVeoStatus(scene, operationName);
              }}
              onToggleTakeForm={() => {
                setTakeError("");
                if (openTakeSceneId === scene.id) {
                  setOpenTakeSceneId(null);
                  return;
                }
                setTakeDraft(emptyTakeDraft(scene.provider, scene.takes.length));
                setOpenTakeSceneId(scene.id);
              }}
              onCloseTakeForm={() => setOpenTakeSceneId(null)}
              onChangeTakeDraft={setTakeDraft}
              onSubmitTake={() => submitTake(scene)}
              onRemoveTake={(take) => removeTake(scene, take)}
              onSendTakeToRoughCut={(take) => onSendTakeToRoughCut(take, scene)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AiSceneCard({
  scene,
  index,
  aspectRatio,
  workspace,
  resources,
  statusBanner,
  isVeoBusy,
  isTakeFormOpen,
  takeDraft,
  takeError,
  notify,
  onUpdate,
  onRemove,
  onGenerateVeo,
  onCheckVeoStatus,
  onToggleTakeForm,
  onCloseTakeForm,
  onChangeTakeDraft,
  onSubmitTake,
  onRemoveTake,
  onSendTakeToRoughCut,
}: {
  scene: AiScene;
  index: number;
  aspectRatio: string;
  workspace: Workspace;
  resources: Resource[];
  statusBanner?: VeoBanner;
  isVeoBusy: boolean;
  isTakeFormOpen: boolean;
  takeDraft: TakeDraft;
  takeError: string;
  notify: Notify;
  onUpdate: (patch: Partial<AiScene>) => void;
  onRemove: () => void;
  onGenerateVeo: () => void;
  onCheckVeoStatus: (operationName: string) => void;
  onToggleTakeForm: () => void;
  onCloseTakeForm: () => void;
  onChangeTakeDraft: (updater: (prev: TakeDraft) => TakeDraft) => void;
  onSubmitTake: () => void;
  onRemoveTake: (take: AiTake) => void;
  onSendTakeToRoughCut: (take: AiTake) => void;
}) {
  return (
    <section className="ai-scene-card" aria-label={`AI scene ${index + 1}`}>
      <div className="subsection-heading">
        <span className="prompt-part">
          AI Scene {String(index + 1).padStart(2, "0")} <i />{" "}
          {aiProviderLabels[scene.provider]}
        </span>
        <Button
          isIconOnly
          variant="ghost"
          size="sm"
          aria-label={`Remove AI scene ${index + 1}`}
          onPress={onRemove}
        >
          <Trash2 size={15} />
        </Button>
      </div>

      <div className="form-grid three-columns">
        <Field
          label={`AI scene ${index + 1} label`}
          value={scene.label}
          maxLength={100}
          onChange={(label) => onUpdate({ label })}
        />
        <SelectField
          label={`AI scene ${index + 1} provider`}
          value={scene.provider}
          onChange={(value) => onUpdate({ provider: value as AiProvider })}
        >
          {activeAiProviders.map((provider) => (
            <option key={provider} value={provider}>
              {aiProviderLabels[provider]}
            </option>
          ))}
          {scene.provider === "dreamina" && (
            <option value="dreamina">{aiProviderLabels.dreamina}</option>
          )}
        </SelectField>
        <Field
          label={`AI scene ${index + 1} target clip (s)`}
          type="number"
          min={1}
          max={300}
          step={1}
          value={scene.targetDurationSec ?? ""}
          onChange={(value) => {
            if (!value.trim()) {
              onUpdate({ targetDurationSec: undefined });
              return;
            }
            const num = Number(value);
            onUpdate({
              targetDurationSec: Number.isFinite(num)
                ? Math.min(300, Math.max(1, num))
                : undefined,
            });
          }}
        />
      </div>

      <MentionField
        label={`AI scene ${index + 1} prompt`}
        value={scene.prompt}
        workspace={workspace}
        maxLength={30000}
        placeholder={`Describe ${aspectRatio} framing, camera motion, lighting, and type @ to tag Models, Backgrounds, Actions, Voices, or Music…`}
        onChange={(prompt) => onUpdate({ prompt })}
      />
      <Field
        label={`AI scene ${index + 1} negative cues (optional)`}
        value={scene.negativePrompt ?? ""}
        maxLength={30000}
        placeholder="Optional shot-specific negative constraints…"
        onChange={(value) =>
          onUpdate({ negativePrompt: value.trim() ? value : undefined })
        }
      />

      {resources.length > 0 && (
        <details
          className="retained-prompts"
          open={scene.referenceResourceIds.length > 0}
        >
          <summary>
            Reference resources ({scene.referenceResourceIds.length} linked)
          </summary>
          <div className="resource-checklist">
            {resources.map((resource) => (
              <Checkbox
                key={resource.id}
                label={resource.title}
                checked={scene.referenceResourceIds.includes(resource.id)}
                onChange={() =>
                  onUpdate({
                    referenceResourceIds: toggleIdInList(
                      scene.referenceResourceIds,
                      resource.id,
                    ),
                  })
                }
              />
            ))}
          </div>
        </details>
      )}

      <div className="button-row ai-scene-actions">
        <Button
          variant="ghost"
          size="sm"
          onPress={() => {
            void copyText(
              appendMentionContext(scene.prompt, workspace),
              notify,
            );
          }}
        >
          <Copy size={14} /> Copy scene prompt
        </Button>
        <Button
          variant="secondary"
          size="sm"
          isDisabled={isVeoBusy}
          onPress={onGenerateVeo}
        >
          <Video size={14} />
          {isVeoBusy ? "Contacting Veo API…" : "Generate via Gemini Veo API"}
        </Button>
        {statusBanner?.operationName && (
          <Button
            variant="secondary"
            size="sm"
            isDisabled={isVeoBusy}
            onPress={() => {
              if (statusBanner.operationName) {
                onCheckVeoStatus(statusBanner.operationName);
              }
            }}
          >
            Check Veo status
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          isDisabled={scene.takes.length >= 50}
          onPress={onToggleTakeForm}
        >
          <Plus size={14} /> {isTakeFormOpen ? "Hide take form" : "Log take"}
        </Button>
      </div>

      {statusBanner && (
        <div
          className={
            statusBanner.kind === "error" ? "form-error" : "info-callout"
          }
          role={statusBanner.kind === "error" ? "alert" : "status"}
        >
          <p>{statusBanner.text}</p>
        </div>
      )}

      {isTakeFormOpen && (
        <TakeLogForm
          draft={takeDraft}
          resources={resources}
          error={takeError}
          onChange={onChangeTakeDraft}
          onCancel={onCloseTakeForm}
          onSubmit={onSubmitTake}
        />
      )}

      {scene.takes.length > 0 && (
        <div className="takes-grid">
          {scene.takes.map((take) => (
            <TakeCard
              key={take.id}
              take={take}
              isWinner={scene.winningTakeId === take.id}
              linkedResource={
                take.resourceId
                  ? resources.find((r) => r.id === take.resourceId)
                  : undefined
              }
              onToggleWinner={() =>
                onUpdate({
                  winningTakeId:
                    scene.winningTakeId === take.id ? undefined : take.id,
                })
              }
              onSendToRoughCut={() => onSendTakeToRoughCut(take)}
              onRemove={() => onRemoveTake(take)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function TakeLogForm({
  draft,
  resources,
  error,
  onChange,
  onCancel,
  onSubmit,
}: {
  draft: TakeDraft;
  resources: Resource[];
  error: string;
  onChange: (updater: (prev: TakeDraft) => TakeDraft) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="take-log-form">
      <div className="form-grid">
        <Field
          label="Take label"
          value={draft.label}
          maxLength={120}
          onChange={(label) => onChange((prev) => ({ ...prev, label }))}
        />
        <SelectField
          label="Take provider"
          value={draft.provider}
          onChange={(value) =>
            onChange((prev) => ({ ...prev, provider: value as AiProvider }))
          }
        >
          {activeAiProviders.map((provider) => (
            <option key={provider} value={provider}>
              {aiProviderLabels[provider]}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Linked workspace resource (optional)"
          value={draft.resourceId}
          onChange={(resourceId) =>
            onChange((prev) => ({ ...prev, resourceId }))
          }
        >
          <option value="">None</option>
          {resources.map((resource) => (
            <option key={resource.id} value={resource.id}>
              {resource.title} ({humanize(resource.kind)})
            </option>
          ))}
        </SelectField>
        <Field
          label="Local relative path (optional)"
          value={draft.localRelativePath}
          placeholder="episodes/<id>/takes/flow-take1.mp4"
          onChange={(localRelativePath) =>
            onChange((prev) => ({ ...prev, localRelativePath }))
          }
        />
      </div>
      <Field
        label="External HTTPS URL (optional)"
        type="url"
        value={draft.externalUrl}
        placeholder="https://…"
        onChange={(externalUrl) =>
          onChange((prev) => ({ ...prev, externalUrl }))
        }
      />
      <Field
        label="Take notes"
        value={draft.notes}
        maxLength={2000}
        placeholder="Motion quality, character continuity, audio sync…"
        onChange={(notes) => onChange((prev) => ({ ...prev, notes }))}
      />
      {error && <ErrorMessage error={error} />}
      <div className="button-row">
        <Button variant="ghost" size="sm" onPress={onCancel}>
          Cancel
        </Button>
        <Button variant="secondary" size="sm" onPress={onSubmit}>
          <Check size={14} /> Save take to scene
        </Button>
      </div>
    </div>
  );
}

function TakeCard({
  take,
  isWinner,
  linkedResource,
  onToggleWinner,
  onSendToRoughCut,
  onRemove,
}: {
  take: AiTake;
  isWinner: boolean;
  linkedResource?: Resource;
  onToggleWinner: () => void;
  onSendToRoughCut: () => void;
  onRemove: () => void;
}) {
  return (
    <div className={`take-card ${isWinner ? "is-winner" : ""}`}>
      <div className="take-card-head">
        <div>
          <strong>{take.label}</strong>
          <span className="field-hint">{aiProviderLabels[take.provider]}</span>
        </div>
        {isWinner && (
          <span className="winner-badge">
            <Trophy size={12} /> Winning take
          </span>
        )}
      </div>
      {linkedResource && (
        <p className="take-source">Resource: {linkedResource.title}</p>
      )}
      {take.localRelativePath && (
        <p className="take-source">
          Local: <code>{take.localRelativePath}</code>
        </p>
      )}
      {take.externalUrl && (
        <p className="take-source">
          <a
            className="text-link"
            href={take.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open external take <ExternalLink size={12} />
          </a>
        </p>
      )}
      {take.notes && <p className="take-notes">{take.notes}</p>}
      <div className="button-row">
        <Button
          variant={isWinner ? "secondary" : "ghost"}
          size="sm"
          onPress={onToggleWinner}
        >
          <Trophy size={13} /> {isWinner ? "Selected winner" : "Pick winner"}
        </Button>
        <Button variant="ghost" size="sm" onPress={onSendToRoughCut}>
          <Scissors size={13} /> Add to rough cut
        </Button>
        <Button
          variant="ghost"
          isIconOnly
          size="sm"
          aria-label={`Remove take ${take.label}`}
          onPress={onRemove}
        >
          <Trash2 size={14} />
        </Button>
      </div>
    </div>
  );
}
