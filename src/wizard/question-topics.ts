import type { QuestionsAnswer } from "../ai/design-model";

/**
 * The core design topics the New Site wizard always covers (#294, grill
 * Q13), unless the brief already answers them, each with plain answers to
 * fall back on when the AI site creator gives none that can be used.
 */
export const CORE_TOPICS = [
  { id: "light-dark", label: "Light or dark" },
  { id: "loudness", label: "How loud" },
  { id: "type", label: "Lettering" },
  { id: "colours", label: "Colours" },
] as const;

export type CoreTopic = (typeof CORE_TOPICS)[number]["id"];

export const isCoreTopic = (value: string): value is CoreTopic => CORE_TOPICS.some((t) => t.id === value);

type ModelQuestion = QuestionsAnswer["questions"][number];

const palette = (...colours: string[]) => ({ kind: "palette" as const, colours, font: "" });
const typeface = (font: string) => ({ kind: "type" as const, colours: [], font });

/** The plain question for a core topic, with answers that suit any band. */
export const DEFAULT_QUESTIONS: Record<CoreTopic, ModelQuestion> = {
  "light-dark": {
    topic: "light-dark",
    question: "Should the Site be light or dark?",
    answers: [
      { label: "Light: dark words on a pale background", picture: palette("#ffffff", "#f2f2f2", "#1a1a1a") },
      { label: "Dark: pale words on a dark background", picture: palette("#111111", "#262626", "#f5f5f5") },
    ],
  },
  loudness: {
    topic: "loudness",
    question: "How loud should the look be?",
    answers: [
      { label: "Calm and quiet, plenty of space", picture: palette("#f4f1ea", "#d9d3c7", "#3d3a35") },
      { label: "In between", picture: palette("#ffffff", "#2b59c3", "#1a1a1a") },
      { label: "Loud and bold, big type and strong colour", picture: palette("#ff2e63", "#111111", "#ffe600") },
    ],
  },
  type: {
    topic: "type",
    question: "What kind of lettering suits the headings?",
    answers: [
      { label: "Clean and modern", picture: typeface("Inter") },
      { label: "Tall and condensed, like a gig poster", picture: typeface("Bebas Neue") },
      { label: "Classic, with serifs", picture: typeface("Playfair Display") },
      { label: "Hand-written", picture: typeface("Permanent Marker") },
    ],
  },
  colours: {
    topic: "colours",
    question: "Which colours feel right?",
    answers: [
      { label: "Black and white with one bright colour", picture: palette("#000000", "#ffffff", "#ff3b30") },
      { label: "Warm: reds, oranges and creams", picture: palette("#b23a1d", "#e8833a", "#f6e7cb") },
      { label: "Cool: blues and greens", picture: palette("#0b3954", "#087e8b", "#bfd7ea") },
      { label: "Muted and earthy", picture: palette("#5c5346", "#a39171", "#e3dccf") },
    ],
  },
};
