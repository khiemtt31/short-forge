import { createWorkspace } from "../../src/lib/seed";

export function readyWorkspace() {
  const workspace = createWorkspace(true);
  const episode = workspace.episodes[0];
  episode.title = "An approved production test";
  episode.facts = [
    {
      id: crypto.randomUUID(),
      claim: "Creator-approved claim for an isolated demo test.",
      sourceUrl: "https://science.nasa.gov/",
      verified: true,
      notes: "Fixture only; no actual generation occurs.",
    },
  ];
  episode.beats = episode.beats.map((beat) => ({
    ...beat,
    visual: `Approved action for ${beat.label}.`,
  }));
  episode.dreamina.part1 =
    "Approved first ten-second prompt for the local demo.";
  episode.dreamina.part2 = "Approved continuation prompt for the local demo.";
  return workspace;
}
