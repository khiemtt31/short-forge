"use client";

import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Copy,
  ExternalLink,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import { useStudio } from "@/lib/client/studio-provider";
import {
  binCategories,
  characterSchema,
  createEpisode,
  formatScopes,
  getResourceBinCategory,
  getResourceFormatScope,
  removeResource,
  resourceCategories,
  resourceKinds,
  resourceSchema,
  videoFormatSettings,
  type BinCategory,
  type Character,
  type Episode,
  type FormatScope,
  type Resource,
} from "@/lib/domain";
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorMessage,
  Field,
  SectionHeading,
  SelectField,
  copyText,
  errorText,
  formatDuration,
  humanize,
  type Notify,
} from "./ui";

type FileCleanup = { path: string; title: string };
function readCleanupQueue(key: string): FileCleanup[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value)
      ? value
          .filter(
            (item) =>
              typeof item?.path === "string" && typeof item?.title === "string",
          )
          .slice(0, 200)
      : [];
  } catch {
    return [];
  }
}

const kindIcons = {
  image: ImageIcon,
  video: Film,
  audio: AudioLines,
  document: FileText,
  link: Link2,
};

export function Resources({ notify }: { notify: Notify }) {
  const { workspace, updateWorkspace, deleteStoredFile, user, isSaving } =
    useStudio();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [kind, setKind] = useState("all");
  const [editing, setEditing] = useState<Resource | "new" | null>(null);
  const [preview, setPreview] = useState<Resource | null>(null);
  const cleanupKey = `shortforge:file-cleanup:${user?.id || "signed-out"}`;
  const [cleanup, setCleanup] = useState<FileCleanup[]>(() =>
    readCleanupQueue(cleanupKey),
  );
  const persistCleanup = (items: FileCleanup[]) => {
    localStorage.setItem(cleanupKey, JSON.stringify(items));
    setCleanup(items);
  };
  const retryCleanup = async (item: FileCleanup) => {
    try {
      await deleteStoredFile(item.path);
      persistCleanup(cleanup.filter((entry) => entry.path !== item.path));
      notify("The private file was deleted from Storage.");
    } catch (error) {
      notify(
        `File cleanup still needs attention: ${errorText(error)}`,
        "error",
      );
    }
  };
  const resources = workspace.resources.filter(
    (resource) =>
      (category === "all" || resource.category === category) &&
      (kind === "all" || resource.kind === kind) &&
      `${resource.title} ${resource.notes} ${resource.tags.join(" ")}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const remove = async (resource: Resource) => {
    if (
      !window.confirm(
        `Remove “${resource.title}” from the library and linked episodes?${resource.storagePath ? " Its private stored file will also be deleted." : ""}`,
      )
    )
      return;
    const pending = resource.storagePath
      ? { path: resource.storagePath, title: resource.title }
      : null;
    const queue = pending
      ? [...cleanup.filter((entry) => entry.path !== pending.path), pending]
      : cleanup;
    try {
      if (pending) persistCleanup(queue);
      await updateWorkspace(removeResource(workspace, resource.id));
    } catch (error) {
      if (pending) {
        try {
          persistCleanup(cleanup);
        } catch {
          /* Keep the existing visible retry record. */
        }
      }
      notify(errorText(error), "error");
      return;
    }
    if (pending) {
      try {
        await deleteStoredFile(pending.path);
        persistCleanup(queue.filter((entry) => entry.path !== pending.path));
      } catch {
        notify(
          "Resource removed. Its stored file still needs cleanup; use Retry file cleanup below.",
          "error",
        );
        return;
      }
    }
    notify("Resource and its references were removed.");
  };
  const open = (resource: Resource) => {
    const url = resource.storagePath
      ? `/api/resources/${resource.id}/open`
      : resource.url;
    if (!url) {
      notify("This resource contains notes only.", "error");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR CREATIVE BUILDING BLOCKS</span>
          <h1>
            Keep the good <em>stuff.</em>
          </h1>
          <p>
            Every reference, voice, and little detail. Ready for its next scene.
          </p>
        </div>
        <Button className="accent-button" onPress={() => setEditing("new")}>
          <Plus size={17} /> Add resource
        </Button>
      </div>
      <div className="library-summary">
        <div>
          <FolderOpen size={21} />
          <strong>{workspace.resources.length}</strong>
          <span>resources in your library</span>
        </div>
        <p>
          Private files live in your private Supabase Storage. External links
          stay with their original provider.
        </p>
      </div>
      {cleanup.length > 0 && (
        <section className="cleanup-notice">
          <h3>Private file cleanup needs attention</h3>
          <p>
            These files are no longer needed by a resource. Retry deletion to
            finish removing them from Storage.
          </p>
          {cleanup.map((item) => (
            <div className="cleanup-item" key={item.path}>
              <div>
                <strong>{item.title}</strong>
                <code>{item.path}</code>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onPress={() => {
                  void retryCleanup(item);
                }}
              >
                Retry file cleanup
              </Button>
            </div>
          ))}
        </section>
      )}
      <div className="filter-bar">
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Search resources"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search resources, notes, or tags…"
          />
        </div>
        <SelectField label="Category" value={category} onChange={setCategory}>
          <option value="all">All categories</option>
          {resourceCategories.map((value) => (
            <option key={value} value={value}>
              {humanize(value)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Type" value={kind} onChange={setKind}>
          <option value="all">All types</option>
          {resourceKinds.map((value) => (
            <option key={value} value={value}>
              {humanize(value)}
            </option>
          ))}
        </SelectField>
      </div>
      {resources.length ? (
        <div className="resource-grid">
          {resources.map((resource) => {
            const Icon = kindIcons[resource.kind];
            return (
              <article className="resource-card" key={resource.id}>
                <button
                  className={`resource-cover resource-${resource.kind}`}
                  aria-label={`Preview ${resource.title}`}
                  onClick={() => setPreview(resource)}
                >
                  <Icon size={34} strokeWidth={1.2} />
                  <span>{humanize(resource.kind)}</span>
                  <span className="resource-location">
                    {resource.localRelativePath
                      ? "LOCAL DISK"
                      : resource.storagePath
                        ? "PRIVATE FILE"
                        : resource.url
                          ? "EXTERNAL LINK"
                          : "NOTE"}
                  </span>
                </button>
                <div className="resource-card-body">
                  <span className="eyebrow">
                    {humanize(resource.category)} ·{" "}
                    {humanize(getResourceBinCategory(resource))} ·{" "}
                    {getResourceFormatScope(resource) === "both"
                      ? "9:16 + 16:9"
                      : videoFormatSettings[
                          getResourceFormatScope(resource) as "short" | "long_form"
                        ].aspectRatio}
                  </span>
                  <h3>{resource.title}</h3>
                  <p>
                    {resource.notes ||
                      resource.localRelativePath ||
                      resource.filename ||
                      resource.url}
                  </p>
                  <div className="tag-list">
                    {resource.tags.slice(0, 4).map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                  <div className="resource-card-foot">
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => setEditing(resource)}
                    >
                      Edit details
                    </Button>
                    <div className="row-actions">
                      {(resource.url || resource.storagePath) && (
                        <Button
                          variant="ghost"
                          isIconOnly
                          size="sm"
                          aria-label={`Open ${resource.title}`}
                          onPress={() => {
                            void open(resource);
                          }}
                        >
                          <ExternalLink size={15} />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        isIconOnly
                        size="sm"
                        aria-label={`Delete resource ${resource.title}`}
                        isDisabled={isSaving}
                        onPress={() => {
                          void remove(resource);
                        }}
                      >
                        <Trash2 size={15} />
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={
            query || category !== "all" || kind !== "all"
              ? "Nothing matches those filters"
              : "Your next creation starts with a collection."
          }
          description={
            query || category !== "all" || kind !== "all"
              ? "Try a different search or category."
              : "Add your approved character images, voices, outro, source links, and inspiration."
          }
          action={
            <Button variant="secondary" onPress={() => setEditing("new")}>
              <Plus size={16} /> Add a resource
            </Button>
          }
        />
      )}
      {editing && (
        <ResourceDialog
          resource={editing === "new" ? undefined : editing}
          notify={notify}
          onClose={() => {
            setEditing(null);
            setCleanup(readCleanupQueue(cleanupKey));
          }}
        />
      )}
      {preview && (
        <ResourcePreview
          resource={preview}
          notify={notify}
          onClose={() => setPreview(null)}
          onOpen={() => {
            void open(preview);
          }}
        />
      )}
    </>
  );
}

function ResourceDialog({
  resource,
  notify,
  onClose,
}: {
  resource?: Resource;
  notify: Notify;
  onClose: () => void;
}) {
  const {
    workspace,
    updateWorkspace,
    uploadFile,
    deleteStoredFile,
    user,
    isSaving,
  } = useStudio();
  const workspaceRef = useRef(workspace);
  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const [draft, setDraft] = useState<Resource>(() =>
    resource
      ? structuredClone(resource)
      : {
          id: crypto.randomUUID(),
          title: "",
          kind: "link",
          category: "reference",
          url: "",
          notes: "",
          tags: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
  );
  const [file, setFile] = useState<File | null>(null);
  const [tags, setTags] = useState(draft.tags.join(", "));
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<Resource>) => {
    setDirty(true);
    setDraft((value) => ({ ...value, ...patch }));
  };
  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    set({
      title: draft.title || selected.name,
      kind: selected.type.startsWith("image/")
        ? "image"
        : selected.type.startsWith("video/")
          ? "video"
          : selected.type.startsWith("audio/")
            ? "audio"
            : "document",
    });
  };
  const close = () => {
    if (uploading || isSaving) return;
    if (!resource && draft.storagePath) {
      if (
        !window.confirm(
          "This uploaded file has not been saved as a resource. Discard it and remove the uploaded file?",
        )
      )
        return;
      setUploading(true);
      void deleteStoredFile(draft.storagePath)
        .then(() => {
          const key = `shortforge:file-cleanup:${user?.id || "signed-out"}`;
          localStorage.setItem(
            key,
            JSON.stringify(
              readCleanupQueue(key).filter(
                (item) => item.path !== draft.storagePath,
              ),
            ),
          );
          onClose();
        })
        .catch((cause) =>
          setError(
            `The uploaded file is still in Storage. Retry saving or discarding it: ${errorText(cause)}`,
          ),
        )
        .finally(() => setUploading(false));
      return;
    }
    if (
      (dirty || file !== null) &&
      !window.confirm("Discard unsaved resource changes?")
    )
      return;
    onClose();
  };
  const save = async () => {
    setError("");
    setUploading(true);
    try {
      let next: Resource = {
        ...draft,
        ...(draft.localRelativePath?.trim()
          ? { localRelativePath: draft.localRelativePath.trim() }
          : { localRelativePath: undefined }),
        tags: [
          ...new Set(
            tags
              .split(",")
              .map((tag) => tag.trim())
              .filter(Boolean),
          ),
        ],
        updatedAt: new Date().toISOString(),
      };
      if (!next.localRelativePath) {
        delete next.localRelativePath;
      }
      if (file && !draft.storagePath) {
        const uploaded = await uploadFile(file);
        next = {
          ...next,
          storagePath: uploaded.path,
          filename: uploaded.filename,
          mimeType: uploaded.mimeType,
          size: uploaded.size,
          url: "",
        };
        setDraft(next);
        setFile(null);
        const key = `shortforge:file-cleanup:${user?.id || "signed-out"}`;
        const pending = readCleanupQueue(key);
        localStorage.setItem(
          key,
          JSON.stringify([
            ...pending.filter((item) => item.path !== uploaded.path),
            { path: uploaded.path, title: next.title || uploaded.filename },
          ]),
        );
      }
      const parsed = resourceSchema.safeParse(next);
      if (!parsed.success)
        throw new Error(
          parsed.error.issues.map((issue) => issue.message).join(" "),
        );
      const latestWorkspace = workspaceRef.current;
      await updateWorkspace({
        ...latestWorkspace,
        resources: resource
          ? latestWorkspace.resources.map((item) =>
              item.id === resource.id ? parsed.data : item,
            )
          : [parsed.data, ...latestWorkspace.resources],
      });
      if (next.storagePath) {
        const key = `shortforge:file-cleanup:${user?.id || "signed-out"}`;
        try {
          localStorage.setItem(
            key,
            JSON.stringify(
              readCleanupQueue(key).filter(
                (item) => item.path !== next.storagePath,
              ),
            ),
          );
        } catch {
          /* A retained cleanup record is safe: the backend refuses deletion while attached. */
        }
      }
      notify(
        resource ? "Resource updated." : "Resource added to your library.",
      );
      onClose();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setUploading(false);
    }
  };
  return (
    <Dialog
      title={resource ? "Refine the details." : "Save something worth keeping."}
      description="A file, a link, or a useful note. Give it a good home."
      onClose={close}
      busy={uploading || isSaving}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field
          label="Resource title"
          value={draft.title}
          onChange={(title) => set({ title })}
          required
          maxLength={200}
          autoFocus
        />
        <div className="form-grid">
          <SelectField
            label="Type"
            value={draft.kind}
            onChange={(kind) => set({ kind: kind as Resource["kind"] })}
          >
            {resourceKinds.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Category"
            value={draft.category}
            onChange={(category) =>
              set({ category: category as Resource["category"] })
            }
          >
            {resourceCategories.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Edit Hub bin"
            value={draft.binCategory ?? ""}
            onChange={(value) =>
              set({
                binCategory: value ? (value as BinCategory) : undefined,
              })
            }
          >
            <option value="">
              Auto ({humanize(getResourceBinCategory({ ...draft, binCategory: undefined }))})
            </option>
            {binCategories.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Format scope"
            value={draft.formatScope ?? "both"}
            onChange={(value) =>
              set({ formatScope: value as FormatScope })
            }
          >
            {formatScopes.map((value) => (
              <option key={value} value={value}>
                {value === "both"
                  ? "Both Shorts & Long-form"
                  : value === "short"
                    ? "Shorts (9:16)"
                    : "Long-form (16:9)"}
              </option>
            ))}
          </SelectField>
        </div>
        <Field
          label="Local workspace path (optional)"
          value={draft.localRelativePath ?? ""}
          onChange={(value) =>
            set({
              localRelativePath: value || undefined,
            })
          }
          placeholder="shared-bins/broll/mars-orbit.mp4"
          hint="Workspace-relative path inside your Local Companion Daemon root (no .. or absolute paths)."
        />
        {draft.storagePath ? (
          <div className="file-attached">
            <FileText size={20} />
            <div>
              <strong>{draft.filename || "Private file"}</strong>
              <span>Saved in your Supabase Storage</span>
            </div>
            <CheckMark />
          </div>
        ) : (
          <>
            <Field
              label="External URL"
              type="url"
              value={draft.url}
              onChange={(url) => set({ url })}
              placeholder="https://…"
              hint="HTTPS only. Notes can be saved without a link."
            />
            {!resource && (
              <label
                className="upload-zone"
              >
                <Upload size={23} />
                <strong>
                  {file ? file.name : "Or choose a file to upload"}
                </strong>
                <span>
                  Images, videos, audio, and documents · Up to 100 MB
                </span>
                <input
                  type="file"
                  onChange={selectFile}
                  aria-label="Choose resource file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4,application/pdf,text/plain,text/csv,application/json"
                />
              </label>
            )}
          </>
        )}
        <Field
          label="Notes & usage guidance"
          multiline
          value={draft.notes}
          onChange={(notes) => set({ notes })}
          placeholder="What should your future self know? Credits, usage rights, character continuity…"
        />
        <Field
          label="Tags"
          value={tags}
          onChange={(value) => {
            setDirty(true);
            setTags(value);
          }}
          placeholder="outro, approved, science"
          hint="Separate tags with commas."
        />
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button
            variant="secondary"
            onPress={close}
            isDisabled={uploading || isSaving}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="accent-button"
            isDisabled={isSaving || uploading}
          >
            {uploading
              ? "Saving resource…"
              : resource
                ? "Save changes"
                : "Add resource"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function CheckMark() {
  return <span className="check-mark">✓</span>;
}

function ResourcePreview({
  resource,
  notify,
  onClose,
  onOpen,
}: {
  resource: Resource;
  notify: Notify;
  onClose: () => void;
  onOpen: () => void;
}) {
  const { resolveResourceUrl } = useStudio();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const blobRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (blobRef.current) {
        URL.revokeObjectURL(blobRef.current);
        blobRef.current = null;
      }
    };
  }, []);
  const load = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const resolved = await resolveResourceUrl(resource);
      if (controller.signal.aborted) {
        if (resolved.startsWith("blob:")) URL.revokeObjectURL(resolved);
        return;
      }
      if (blobRef.current) {
        URL.revokeObjectURL(blobRef.current);
        blobRef.current = null;
      }
      if (resolved.startsWith("blob:")) blobRef.current = resolved;
      setUrl(resolved);
    } catch (error) {
      if (!controller.signal.aborted) notify(errorText(error), "error");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  return (
    <Dialog
      title={resource.title}
      description={`${humanize(resource.category)} · ${resource.localRelativePath ? "Local companion disk" : resource.storagePath ? "Private Supabase file" : resource.url ? "External link" : "Saved note"}`}
      onClose={onClose}
      wide
    >
      {!url &&
        ["image", "video", "audio"].includes(resource.kind) &&
        (resource.storagePath || resource.localRelativePath || resource.url) && (
          <div className="preview-placeholder">
            <Button
              variant="secondary"
              onPress={() => {
                void load();
              }}
              isDisabled={loading}
            >
              {loading ? "Opening preview…" : "Load media preview"}
            </Button>
            <p>
              {resource.localRelativePath
                ? "Streams locally from your paired companion daemon."
                : "External previews contact the linked provider."}
            </p>
          </div>
        )}
      {url && resource.kind === "image" && (
        <Image
          className="resource-media"
          src={url}
          alt={resource.title}
          width={1200}
          height={800}
          unoptimized
          style={{ height: "auto" }}
        />
      )}
      {url && resource.kind === "video" && (
        <video
          className="resource-media"
          src={url}
          controls
          preload="metadata"
        />
      )}
      {url && resource.kind === "audio" && (
        <audio
          className="resource-audio"
          src={url}
          controls
          preload="metadata"
        />
      )}
      <div className="preview-notes">
        <h3>Notes</h3>
        <p>{resource.notes || "No notes added yet."}</p>
      </div>
      <div className="tag-list">
        {resource.tags.map((tag) => (
          <span key={tag}>{tag}</span>
        ))}
      </div>
      <div className="dialog-actions">
        <Button
          variant="secondary"
          onPress={() => {
            void copyText(resource.notes || resource.url, notify);
          }}
        >
          <Copy size={15} /> Copy {resource.notes ? "notes" : "link"}
        </Button>
        {(resource.url || resource.storagePath) && (
          <Button className="accent-button" onPress={onOpen}>
            <ExternalLink size={15} /> Open original
          </Button>
        )}
      </div>
    </Dialog>
  );
}

export function Characters({ notify }: { notify: Notify }) {
  const { workspace, updateWorkspace } = useStudio();
  const [editing, setEditing] = useState<Character | "new" | null>(null);
  const remove = async (character: Character) => {
    if (
      !window.confirm(
        `Remove ${character.name} from the cast and linked episodes?`,
      )
    )
      return;
    try {
      await updateWorkspace({
        ...workspace,
        characters: workspace.characters.filter(
          (item) => item.id !== character.id,
        ),
        episodes: workspace.episodes.map((episode) => ({
          ...episode,
          characterIds: episode.characterIds.filter(
            (id) => id !== character.id,
          ),
        })),
        templates: workspace.templates.map((template) => ({
          ...template,
          episode: {
            ...template.episode,
            characterIds: template.episode.characterIds.filter(
              (id) => id !== character.id,
            ),
          },
        })),
      });
      notify("Character removed.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">THE FAMILIAR FACES</span>
          <h1>
            A cast with <em>character.</em>
          </h1>
          <p>Keep the voice, the look, and the little quirks consistent.</p>
        </div>
        <Button className="accent-button" onPress={() => setEditing("new")}>
          <Plus size={17} /> Add character
        </Button>
      </div>
      <div className="info-callout">
        <Users size={19} />
        <p>
          Add the approved Oops Protocol character bible and original assets
          you want every production brief to use.
        </p>
      </div>
      <div className="character-grid">
        {workspace.characters.map((character, index) => (
          <article className="character-card" key={character.id}>
            <div
              className="character-portrait"
              style={
                { "--character-color": character.color } as React.CSSProperties
              }
            >
              <div
                className={`character-glyph character-glyph-${index % 4}`}
                aria-hidden="true"
              >
                <span>{character.name.slice(0, 1)}</span>
                <i />
                <b />
              </div>
              <span className="character-number">
                CAST / {String(index + 1).padStart(2, "0")}
              </span>
              <span className="character-star">✳</span>
            </div>
            <div className="character-card-body">
              <div className="character-name">
                <h2>{character.name}</h2>
                <span style={{ background: character.color }} />
              </div>
              <span className="character-role">{character.role}</span>
              <p>{character.personality}</p>
              <div className="character-card-footer">
                <span>
                  {character.resourceIds.length} reference
                  {character.resourceIds.length === 1 ? "" : "s"}
                </span>
                <div className="row-actions">
                  <Button
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    aria-label={`Delete ${character.name}`}
                    onPress={() => {
                      void remove(character);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => setEditing(character)}
                  >
                    Character bible <ArrowRight size={14} />
                  </Button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!workspace.characters.length && (
        <EmptyState
          title="Every story needs someone interesting."
          description="Add your cast and capture their approved look and voice."
          action={
            <Button variant="secondary" onPress={() => setEditing("new")}>
              Add a character
            </Button>
          }
        />
      )}
      {editing && (
        <CharacterDialog
          character={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          notify={notify}
        />
      )}
    </>
  );
}

function CharacterDialog({
  character,
  onClose,
  notify,
}: {
  character?: Character;
  onClose: () => void;
  notify: Notify;
}) {
  const { workspace, updateWorkspace, isSaving } = useStudio();
  const [draft, setDraft] = useState<Character>(() =>
    character
      ? structuredClone(character)
      : {
          id: crypto.randomUUID(),
          name: "",
          role: "",
          personality: "",
          visualNotes: "",
          voiceNotes: "",
          color: "#a78bfa",
          resourceIds: [],
        },
  );
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const set = (patch: Partial<Character>) => {
    setDirty(true);
    setDraft((value) => ({ ...value, ...patch }));
  };
  const close = () => {
    if (isSaving) return;
    if (dirty && !window.confirm("Discard unsaved character changes?")) return;
    onClose();
  };
  return (
    <Dialog
      title={
        character
          ? `${character.name}, in detail.`
          : "Meet your next character."
      }
      description="These notes and linked references become part of the ChatGPT production brief."
      onClose={close}
      wide
      busy={isSaving}
    >
      <form
        className="dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = characterSchema.safeParse(draft);
          if (!parsed.success) {
            setError(
              parsed.error.issues.map((issue) => issue.message).join(" "),
            );
            return;
          }
          void updateWorkspace({
            ...workspace,
            characters: character
              ? workspace.characters.map((item) =>
                  item.id === character.id ? parsed.data : item,
                )
              : [...workspace.characters, parsed.data],
          })
            .then(() => {
              notify("Character bible saved.");
              onClose();
            })
            .catch((error) => setError(errorText(error)));
        }}
      >
        <div className="form-grid">
          <Field
            label="Character name"
            value={draft.name}
            onChange={(name) => set({ name })}
            required
            maxLength={100}
          />
          <Field
            label="Role in the cast"
            value={draft.role}
            onChange={(role) => set({ role })}
          />
        </div>
        <Field
          label="Personality & comic timing"
          multiline
          value={draft.personality}
          onChange={(personality) => set({ personality })}
        />
        <Field
          label="Visual continuity & model notes"
          multiline
          value={draft.visualNotes}
          onChange={(visualNotes) => set({ visualNotes })}
        />
        <Field
          label="Voice & delivery"
          multiline
          value={draft.voiceNotes}
          onChange={(voiceNotes) => set({ voiceNotes })}
        />
        <Field
          label="Character color"
          type="color"
          value={draft.color}
          onChange={(color) => set({ color })}
        />
        <div className="form-section">
          <SectionHeading
            title="Reference assets"
            description="Link approved models, voice samples, and continuity references."
          />
          {workspace.resources.length ? (
            workspace.resources.map((resource) => (
              <Checkbox
                key={resource.id}
                label={resource.title}
                checked={draft.resourceIds.includes(resource.id)}
                onChange={(checked) =>
                  set({
                    resourceIds: checked
                      ? [...draft.resourceIds, resource.id]
                      : draft.resourceIds.filter((id) => id !== resource.id),
                  })
                }
              />
            ))
          ) : (
            <p className="inline-empty">
              Add approved assets to the Resource library, then link them here.
            </p>
          )}
        </div>
        {error && <ErrorMessage error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" onPress={close} isDisabled={isSaving}>
            Cancel
          </Button>
          <Button className="accent-button" type="submit" isDisabled={isSaving}>
            Save character
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Templates({
  notify,
  onOpen,
}: {
  notify: Notify;
  onOpen: (episode: Episode) => void;
}) {
  const { workspace, updateWorkspace, isSaving } = useStudio();
  const use = async (id: string) => {
    const template = workspace.templates.find((item) => item.id === id);
    if (!template) return;
    const episode = createEpisode(
      `${template.episode.title} (new idea)`,
      template.episode,
    );
    try {
      await updateWorkspace({
        ...workspace,
        episodes: [episode, ...workspace.episodes],
      });
      notify("Your formula is ready for a new story.");
      onOpen(episode);
    } catch (error) {
      notify(errorText(error), "error");
    }
  };
  const remove = async (id: string) => {
    if (
      !window.confirm(
        "Delete this template? Existing episodes will stay in your workspace.",
      )
    )
      return;
    try {
      await updateWorkspace({
        ...workspace,
        templates: workspace.templates.filter((item) => item.id !== id),
      });
      notify("Template deleted.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">GOOD FORMULAS ARE WORTH KEEPING</span>
          <h1>
            Same spark.
            <br />
            <em>New possibilities.</em>
          </h1>
          <p>Keep what works. Make something completely different with it.</p>
        </div>
      </div>
      <div className="info-callout">
        <BookOpen size={19} />
        <p>
          Create a template from any episode using “Save as template” in the
          episode studio. Your structure, prompts, and references are preserved.
        </p>
      </div>
      <div className="template-grid">
        {workspace.templates.map((template, index) => (
          <article className="template-card" key={template.id}>
            <div className={`template-art art-${index % 4}`}>
              <Copy size={33} strokeWidth={1.2} />
              <span>THE CREATIVE FORMULA</span>
              <strong>
                {String(index + 1).padStart(2, "0")}
                <i>↗</i>
              </strong>
            </div>
            <div className="template-card-body">
              <span className="eyebrow">
                {videoFormatSettings[template.episode.format].label} ·{" "}
                {template.episode.aspectRatio} · {formatDuration(template.episode.durationSeconds)} /{" "}
                {template.episode.beats.length} BEATS
              </span>
              <h3>{template.name}</h3>
              <p>
                {template.description ||
                  "A reusable structure for your next video."}
              </p>
              <div className="template-beats">
                {template.episode.beats.slice(0, 6).map((beat) => (
                  <span key={beat.id}>{beat.label}</span>
                ))}
              </div>
              <div className="resource-card-foot">
                <Button
                  variant="secondary"
                  isDisabled={isSaving}
                  onPress={() => {
                    void use(template.id);
                  }}
                >
                  Use template <ArrowRight size={15} />
                </Button>
                <Button
                  variant="ghost"
                  isIconOnly
                  aria-label={`Delete template ${template.name}`}
                  isDisabled={isSaving}
                  onPress={() => {
                    void remove(template.id);
                  }}
                >
                  <Trash2 size={15} />
                </Button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {!workspace.templates.length && (
        <EmptyState
          title="Capture your creative formula."
          description="Open an episode and save it as a template to reuse its structure and details."
        />
      )}
    </>
  );
}
