"use client";

import { ArrowRight, Copy, Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";
import { useStudio } from "@/lib/client/studio-provider";
import {
  createEpisode,
  videoFormatSettings,
  type Character,
  type Episode,
} from "@/lib/domain";
import { removeItemWithConfirm } from "./list-utils";
import {
  Button,
  EmptyState,
  HelpTip,
  Status,
  errorText,
  formatDuration,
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

  const episodes = useMemo(
    () =>
      [...workspace.episodes].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
    [workspace.episodes],
  );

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

  return (
    <>
      <div className="page-heading">
        <div className="heading-with-tip">
          <h1>Ideas</h1>
          <HelpTip
            label="About Ideas"
            text="All Shorts (9:16) and long-form (16:9) drafts sorted by most recently updated."
          />
          <span className="result-count tabular-nums">{episodes.length}</span>
        </div>
        <Button
          className="accent-button"
          data-tour="new-idea-button"
          onPress={onNew}
        >
          <Plus size={17} /> New idea
        </Button>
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
          title="No ideas yet"
          description="Create your first Short or long-form episode."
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
