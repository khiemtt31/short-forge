import type { Workspace } from "./domain";

/**
 * Creates the first authenticated workspace without fictional episodes,
 * characters, resources, or reusable templates. Existing cloud workspaces are
 * never replaced by this default; it is only used when a new owner row is
 * initialized or when a session is cleared.
 */
export function createWorkspace(): Workspace {
  return {
    schemaVersion: 1,
    channel: {
      name: "Oops Protocol",
      tagline: "",
      description: "",
      audience: "",
      tone: "",
      language: "English",
      youtubeUrl: "",
      guidelines: "",
    },
    characters: [],
    resources: [],
    episodes: [],
    templates: [],
  };
}
