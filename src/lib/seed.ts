import { createEpisode, type Workspace } from "./domain";

export function createWorkspace(withExamples = false): Workspace {
  const characters: Workspace["characters"] = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      name: "Nix",
      role: "The curious lead",
      personality:
        "Curious, clever, and a little too confident. Finalize the channel's approved personality here.",
      visualNotes:
        "Attach your approved model sheets and reference images. Keep silhouette, proportions, and outfit consistent.",
      voiceNotes:
        "Attach the approved voice reference and describe delivery, accent, and pacing.",
      color: "#a78bfa",
      resourceIds: [],
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      name: "Byte",
      role: "The chaotic experimenter",
      personality:
        "Turns a simple question into an absurd experiment. Editable starting point, not a finalized character bible.",
      visualNotes: "Use the creator's approved Byte reference assets.",
      voiceNotes: "Add the creator's approved Byte voice reference.",
      color: "#fb923c",
      resourceIds: [],
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      name: "Robo",
      role: "The deadpan explainer",
      personality:
        "Delivers accurate facts with dry comic timing. Confirm against the approved channel bible.",
      visualNotes: "Use the creator's approved Robo reference assets.",
      voiceNotes:
        "Add the approved Robo voice reference; keep knowledge reveals concise.",
      color: "#5eead4",
      resourceIds: [],
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      name: "Cat",
      role: "The wildcard",
      personality:
        "A small reaction can steal the scene. Replace this starting point with the established characterization.",
      visualNotes: "Use the creator's approved Cat reference assets.",
      voiceNotes: "Add approved vocalizations and sound cues.",
      color: "#f9a8d4",
      resourceIds: [],
    },
  ];
  const base = createEpisode("Science + absurd consequence");
  base.concept =
    "One surprising, verified fact triggers an absurd character reaction.";
  base.synopsis =
    "Hook → setup → accurate knowledge reveal → joke → unexpected twist → existing outro.";
  const longForm = createEpisode(
    "An extended Oops Protocol investigation",
    undefined,
    "long_form",
  );
  longForm.concept =
    "Develop a researched question through several connected character experiments.";
  longForm.synopsis =
    "Opening question → sourced explanation → escalating experiments → consequence → recap and existing outro.";
  const state: Workspace = {
    schemaVersion: 1,
    channel: {
      name: "Oops Protocol",
      tagline: "Smart facts. Questionable decisions.",
      description:
        "Intelligent animated comedy that turns accurate science, history, and technology into YouTube Shorts and longer stories.",
      audience:
        "Curious viewers who enjoy fast visual storytelling and absurd comedy.",
      tone: "Curious, witty, visual, and unexpected. One clear fact and a memorable twist.",
      language: "English",
      youtubeUrl: "",
      guidelines:
        "Plan YouTube Shorts in vertical 9:16, usually 20–25 seconds, and long-form YouTube videos in landscape 16:9 with a deliberate chapter and scene structure. Use a strong opening hook. Verify educational claims and retain sources. Maintain character and voice continuity. Shorts use Dreamina Part 1 and Part 2, planned as 10-second clips; account for outro and assembly separately. Long-form videos need individual scene prompts, provider-supported clips, and external editing, narration, and assembly; do not claim Dreamina renders the entire runtime in one generation. Reuse the existing outro. Prefer affordable tools. Require creator review before publishing.",
    },
    characters,
    resources: [],
    episodes: [],
    templates: [
      {
        id: "20000000-0000-4000-8000-000000000001",
        name: "The Oops Protocol formula",
        description:
          "Hook, reveal, joke, twist, and a reusable outro. Two Dreamina parts.",
        episode: base,
      },
      {
        id: "20000000-0000-4000-8000-000000000002",
        name: "The Oops Protocol deep dive",
        description:
          "A landscape investigation with sourced chapters, scene clips, and external assembly.",
        episode: longForm,
      },
    ],
  };
  if (!withExamples) return state;
  const example = createEpisode("What if gravity took a coffee break?");
  example.topic = "Science";
  example.concept =
    "A fictional pause button for gravity makes Byte's snack experiment go spectacularly wrong.";
  example.hook = "Byte holds a big red button: ‘Just one tiny physics update.’";
  example.synopsis =
    "Robo explains the real concept before Byte's fictional gadget makes a mess. Separate the real fact from the comic invention, then end on Cat's reaction.";
  example.characterIds = [characters[1].id, characters[2].id, characters[3].id];
  example.notes =
    "SAMPLE EPISODE. This is a fictional creative starting point. Add researched facts, sources, approved character assets, story beats, and Dreamina prompts before production.";
  state.episodes = [example];
  return state;
}
