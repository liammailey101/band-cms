import type { DirectionLook } from "../db/schema";

/**
 * Answers the stand-in model gives (ADR 0010): Design directions in the
 * shape the real model returns, so the creator can be built, tested and
 * tried locally with no key and no cost. Every brief gets all three, the one
 * whose word the brief mentions first.
 */
export const RECORDED_DIRECTIONS: readonly { when: string; design: DirectionLook }[] = [
  {
    when: "punk",
    design: {
      templateId: "photo-hero",
      summary:
        "A loud, photocopied punk look: the band's photo full width under a heavy condensed name, black and white with one acid-yellow highlight. It keeps the Photo hero template so the photo leads, as the brief asks.",
      css: `/* Stand-in design: photocopied punk. */
:root {
  --bc-color-background: #0d0d0d;
  --bc-color-content-background: #0d0d0d;
  --bc-color-surface: #1c1c1c;
  --bc-color-text: #f2f2f2;
  --bc-color-heading: #ffffff;
  --bc-color-muted-text: #bdbdbd;
  --bc-color-primary: #e6ff00;
  --bc-color-on-primary: #0d0d0d;
  --bc-color-link: #e6ff00;
  --bc-font-heading: "Anton", Impact, sans-serif;
  --bc-font-body: "Space Mono", ui-monospace, monospace;
  --bc-radius: 0;
  --bc-heading-case: uppercase;
  --bc-heading-weight: 400;
}
.c-header {
  border-block-end: 4px solid var(--bc-color-primary);
}
.c-artist-hero__text {
  letter-spacing: 0.02em;
}
.bc-button {
  border: 2px solid currentColor;
  font-family: "Space Mono", ui-monospace, monospace;
  text-transform: uppercase;
}
a:focus-visible,
.bc-button:focus-visible {
  outline: 3px solid var(--bc-color-primary);
  outline-offset: 3px;
}
.c-section__heading {
  border-inline-start: 8px solid var(--bc-color-primary);
  padding-inline-start: var(--bc-space-2);
}`,
    },
  },
  {
    when: "folk",
    design: {
      templateId: "release-spotlight",
      summary:
        "A warm, letterpress folk look: cream paper, deep green ink and a classic serif, with the new Release as the star. Release spotlight suits a band whose brief centres on the new record.",
      css: `/* Stand-in design: letterpress folk. */
:root {
  --bc-color-background: #f6f0e1;
  --bc-color-content-background: #f6f0e1;
  --bc-color-surface: #ece3cc;
  --bc-color-text: #2b2a26;
  --bc-color-heading: #1f3d2b;
  --bc-color-muted-text: #5a564b;
  --bc-color-primary: #1f3d2b;
  --bc-color-on-primary: #f6f0e1;
  --bc-color-link: #1f3d2b;
  --bc-font-heading: "Libre Baskerville", Georgia, serif;
  --bc-font-body: "Lora", Georgia, serif;
  --bc-radius: 2px;
}
.c-header {
  border-block-end: 1px solid #b5a98a;
}
.c-release-latest__heading {
  font-style: italic;
}
a:focus-visible,
.bc-button:focus-visible {
  outline: 3px solid var(--bc-color-link);
  outline-offset: 3px;
}`,
    },
  },
  {
    when: "rock",
    design: {
      templateId: "dark-stage",
      summary:
        "A gig-led stage look: near-black with a hot magenta accent and tall condensed capitals, the next show front and centre. Dark stage suits a band whose brief is all about playing live.",
      css: `/* Stand-in design: stage lights. */
:root {
  --bc-color-background: #08080c;
  --bc-color-content-background: #08080c;
  --bc-color-surface: #17171f;
  --bc-color-text: #ececf1;
  --bc-color-heading: #ffffff;
  --bc-color-muted-text: #b4b4c0;
  --bc-color-primary: #ff3d9a;
  --bc-color-on-primary: #08080c;
  --bc-color-link: #ff7ab8;
  --bc-font-heading: "Bebas Neue", Impact, sans-serif;
  --bc-font-body: "Inter", system-ui, sans-serif;
  --bc-heading-case: uppercase;
  --bc-heading-weight: 400;
}
.c-gig-next {
  border-block: 2px solid var(--bc-color-primary);
}
a:focus-visible,
.bc-button:focus-visible {
  outline: 3px solid var(--bc-color-link);
  outline-offset: 3px;
}`,
    },
  },
];
