"use client";

import { ArrowRight, Copy, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  createEpisode,
  episodeStatuses,
  videoFormats,
  videoFormatSettings,
  type Character,
  type Episode,
} from "@/lib/domain";
import { removeItemWithConfirm } from "./list-utils";
import {
  Button,
  EmptyState,
  SelectField,
  Status,
  errorText,
  formatDuration,
  humanize,
  type Notify,
} from "./ui";

const COVER_GLYPHS = ["?", "—", "↗", "!"] as const;

export function Ideas({
  onNew,
  onOpen,
  notify,
}: {
  onNew: () => void;
  onOpen: (episode: Episode) => void;
  notify: Notify;
}) {
  const { workspace, updateWorkspace, runs, isSaving } = useStudio();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [topic, setTopic] = useState("all");
  const [format, setFormat] = useState("all");

  const topics = useMemo(
    () =>
      Array.from(new Set(workspace.episodes.map((item) => item.topic))).filter(
        Boolean,
      ),
    [workspace.episodes],
  );

  const episodes = useMemo(() => {
    const normalizedQuery = query.toLowerCase();
    return [...workspace.episodes]
      .filter(
        (episode) =>
          (status === "all" || episode.status === status) &&
          (topic === "all" || episode.topic === topic) &&
          (format === "all" || episode.format === format) &&
          `${episode.title} ${episode.topic} ${episode.concept} ${episode.hook}`
            .toLowerCase()
            .includes(normalizedQuery),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [format, query, status, topic, workspace.episodes]);

  const duplicate = async (episode: Episode) => {
    const copy = createEpisode(`${episode.title} (copy)`, episode);
    try {
      await updateWorkspace({
        ...workspace,
        episodes: [copy, ...workspace.episodes],
      });
      onOpen(copy);
      notify("Episode duplicated.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };

  const remove = async (episode: Episode) => {
    const hasActiveRun = runs.some(
      (run) =>
        run.episodeId === episode.id &&
        ["queued", "in_progress"].includes(run.status),
    );
    if (hasActiveRun) {
      notify(
        "Cancel the active production run before deleting this episode.",
        "error",
      );
      return;
    }
    const nextEpisodes = removeItemWithConfirm(
      workspace.episodes,
      episode.id,
      `Delete “${episode.title}”? This removes the episode, not its saved resources.`,
    );
    if (!nextEpisodes) return;
    try {
      await updateWorkspace({ ...workspace, episodes: nextEpisodes });
      notify("Episode deleted.");
    } catch (error) {
      notify(errorText(error), "error");
    }
  };

  const hasFilters =
    Boolean(query) || status !== "all" || topic !== "all" || format !== "all";

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            Ideas in <em>motion.</em>
          </h1>
          <p>
            Collect the sparks. Shape the story. Make something worth watching.
          </p>
        </div>
        <Button className="accent-button" onPress={onNew}>
          <Plus size={17} /> New idea
        </Button>
      </div>

      <div className="filter-bar">
        <div className="search-field">
          <Search size={17} />
          <input
            aria-label="Search episodes"
            placeholder="Search ideas, topics, and hooks…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <SelectField label="Status" value={status} onChange={setStatus}>
          <option value="all">All statuses</option>
          {episodeStatuses.map((value) => (
            <option key={value} value={value}>
              {humanize(value)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Topic" value={topic} onChange={setTopic}>
          <option value="all">All topics</option>
          {topics.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </SelectField>
        <SelectField label="Format" value={format} onChange={setFormat}>
          <option value="all">All formats</option>
          {videoFormats.map((value) => (
            <option key={value} value={value}>
              {videoFormatSettings[value].label}
            </option>
          ))}
        </SelectField>
        <span className="result-count">
          {episodes.length} episode{episodes.length === 1 ? "" : "s"}
        </span>
      </div>

      {episodes.length ? (
        <div className="episode-grid">
          {episodes.map((episode, index) => (
            <EpisodeIdeaCard
              key={episode.id}
              episode={episode}
              index={index}
              characters={workspace.characters}
              isSaving={isSaving}
              onOpen={onOpen}
              onDuplicate={duplicate}
              onRemove={remove}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            hasFilters
              ? "No ideas match just yet"
              : "A blank page. So much possibility."
          }
          description={
            hasFilters
              ? "Try another search or loosen your filters."
              : "Start with a strange question or a fact you can’t stop thinking about."
          }
          action={
            <Button variant="secondary" onPress={onNew}>
              <Plus size={16} /> Add an idea
            </Button>
          }
        />
      )}
    </>
  );
}

function EpisodeIdeaCard({
  episode,
  index,
  characters,
  isSaving,
  onOpen,
  onDuplicate,
  onRemove,
}: {
  episode: Episode;
  index: number;
  characters: Character[];
  isSaving: boolean;
  onOpen: (episode: Episode) => void;
  onDuplicate: (episode: Episode) => Promise<void>;
  onRemove: (episode: Episode) => Promise<void>;
}) {
  const cast = characters.filter((character) =>
    episode.characterIds.includes(character.id),
  );

  return (
    <article className="episode-card">
      <button
        className={`episode-cover art-${index % 4}`}
        onClick={() => onOpen(episode)}
        aria-label={`Open ${episode.title}`}
      >
        <span className="cover-format">
          {videoFormatSettings[episode.format].label} <i />{" "}
          {formatDuration(episode.durationSeconds)} <i /> {episode.aspectRatio}
        </span>
        <span className="cover-glyph" aria-hidden="true">
          {COVER_GLYPHS[index % COVER_GLYPHS.length]}
        </span>
        <span className="cover-topic">{episode.topic || "A new idea"}</span>
        <span className="cover-lines" aria-hidden="true" />
      </button>

      <div className="episode-card-body">
        <Status value={episode.status} />
        <button className="episode-title" onClick={() => onOpen(episode)}>
          <h3>{episode.title}</h3>
        </button>
        <p>
          {episode.hook ||
            episode.concept ||
            "Every great story starts with a little curiosity. Add your hook and see where it goes."}
        </p>

        <div className="episode-card-foot">
          <div className="mini-cast">
            {cast.map((character) => (
              <span
                key={character.id}
                title={character.name}
                style={{
                  background: `${character.color}20`,
                  color: character.color,
                }}
              >
                {character.name[0]}
              </span>
            ))}
            {!cast.length && (
              <span className="no-cast">Cast to be decided</span>
            )}
          </div>
          <div className="row-actions">
            <Button
              isIconOnly
              variant="ghost"
              size="sm"
              aria-label={`Duplicate ${episode.title}`}
              isDisabled={isSaving}
              onPress={() => {
                void onDuplicate(episode);
              }}
            >
              <Copy size={15} />
            </Button>
            <Button
              isIconOnly
              variant="ghost"
              size="sm"
              aria-label={`Delete ${episode.title}`}
              isDisabled={isSaving}
              onPress={() => {
                void onRemove(episode);
              }}
            >
              <Trash2 size={15} />
            </Button>
            <Button
              isIconOnly
              variant="ghost"
              size="sm"
              aria-label={`Edit ${episode.title}`}
              onPress={() => onOpen(episode)}
            >
              <ArrowRight size={16} />
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
