/**
 * Layout primitives (ADR 0014): the few intrinsic layouts every Site
 * wireframe and Page wireframe is arranged with, after Every Layout
 * (https://every-layout.dev/layouts). Each reflows by itself, with no
 * breakpoints, so a wireframe is responsive before it has any look; and each
 * is layout only, with no colour, font, border or shadow, so the look stays
 * wholly in the Site's custom CSS (ADR 0011).
 *
 * They are `bc-` classes in the components layer, a public contract listed in
 * docs/site-css.md. Components put them on their own markup; custom CSS tunes
 * them through the custom properties below, set on the element or any parent.
 */
export type LayoutPrimitive = {
  name: string;
  className: string;
  description: string;
  properties: { name: string; description: string }[];
};

export const LAYOUT_PRIMITIVES: LayoutPrimitive[] = [
  {
    name: "Stack",
    className: "bc-stack",
    description: "Its children one above another, with even space between them",
    properties: [{ name: "--bc-stack-space", description: "The space between children (default the third spacing step)" }],
  },
  {
    name: "Cluster",
    className: "bc-cluster",
    description: "Its children side by side, wrapping onto more rows as they need to (such as links or tags)",
    properties: [
      { name: "--bc-cluster-space", description: "The space between children (default the second spacing step)" },
      { name: "--bc-cluster-justify", description: "How each row lines up: flex-start (default), center, flex-end or space-between" },
    ],
  },
  {
    name: "Sidebar",
    className: "bc-sidebar",
    description: "Two children side by side, the first a narrow sidebar, the second taking the rest; one above the other when the second would be under half the width",
    properties: [
      { name: "--bc-sidebar-width", description: "The sidebar's width when side by side (default 20rem)" },
      { name: "--bc-sidebar-space", description: "The space between them (default the third spacing step)" },
    ],
  },
  {
    name: "Switcher",
    className: "bc-switcher",
    description: "Its children in one row of equal columns, or all one above another when the row is narrower than the threshold",
    properties: [
      { name: "--bc-switcher-threshold", description: "The row width below which they stack (default 40rem)" },
      { name: "--bc-switcher-space", description: "The space between them (default the third spacing step)" },
    ],
  },
  {
    name: "Grid",
    className: "bc-grid",
    description: "Its children in as many equal columns as fit, each at least the minimum width (or the whole row on narrow screens)",
    properties: [
      { name: "--bc-grid-min", description: "The narrowest a column may be (default 16rem)" },
      { name: "--bc-grid-space", description: "The space between them (default the third spacing step)" },
    ],
  },
  {
    name: "Cover",
    className: "bc-cover",
    description: "At least a set height, its `.bc-cover__center` child centred down it and any others at its top and foot",
    properties: [
      { name: "--bc-cover-height", description: "The least height (default 80vh)" },
      { name: "--bc-cover-space", description: "The space round its children (default the third spacing step)" },
    ],
  },
  {
    name: "Reel",
    className: "bc-reel",
    description: 'Its children in one row that scrolls sideways (markup using it gives it `tabindex="0"`, a role and a label, so keyboard users can scroll it)',
    properties: [
      { name: "--bc-reel-item-width", description: "Each child's width (default 16rem, never wider than the reel)" },
      { name: "--bc-reel-space", description: "The space between them (default the third spacing step)" },
    ],
  },
  {
    name: "Center",
    className: "bc-center",
    description: "Its contents in a column no wider than a measure, centred, with space at either side on narrow screens",
    properties: [
      { name: "--bc-center-max", description: "The column's widest (default the Theme's content width)" },
      { name: "--bc-center-gutter", description: "The space at either side (default the third spacing step)" },
    ],
  },
];

export const LAYOUT_PRIMITIVES_CSS = `/* Layout primitives (docs/site-css.md): layout only, and each reflows without breakpoints. */
.bc-stack {
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: var(--bc-stack-space, var(--bc-space-3));
}
.bc-cluster {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: var(--bc-cluster-justify, flex-start);
  gap: var(--bc-cluster-space, var(--bc-space-2));
}
.bc-sidebar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-sidebar-space, var(--bc-space-3));
}
.bc-sidebar > :first-child:not(:only-child) {
  flex-basis: var(--bc-sidebar-width, 20rem);
  flex-grow: 1;
}
.bc-sidebar > :last-child:not(:only-child) {
  flex-basis: 0;
  flex-grow: 999;
  min-inline-size: 50%;
}
.bc-switcher {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-switcher-space, var(--bc-space-3));
}
.bc-switcher > * {
  flex-grow: 1;
  flex-basis: calc((var(--bc-switcher-threshold, 40rem) - 100%) * 999);
}
.bc-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(var(--bc-grid-min, 16rem), 100%), 1fr));
  gap: var(--bc-grid-space, var(--bc-space-3));
}
.bc-cover {
  display: flex;
  flex-direction: column;
  min-block-size: var(--bc-cover-height, 80vh);
  padding: var(--bc-cover-space, var(--bc-space-3));
}
.bc-cover > * {
  margin-block: var(--bc-cover-space, var(--bc-space-3));
}
.bc-cover > :first-child:not(.bc-cover__center) {
  margin-block-start: 0;
}
.bc-cover > :last-child:not(.bc-cover__center) {
  margin-block-end: 0;
}
.bc-cover > .bc-cover__center {
  margin-block: auto;
}
.bc-reel {
  display: flex;
  gap: var(--bc-reel-space, var(--bc-space-3));
  overflow-x: auto;
  overscroll-behavior-inline: contain;
  scroll-snap-type: inline proximity;
}
.bc-reel > * {
  flex: 0 0 min(var(--bc-reel-item-width, 16rem), 100%);
  scroll-snap-align: start;
}
.bc-center {
  box-sizing: content-box;
  max-inline-size: var(--bc-center-max, var(--bc-content-width));
  margin-inline: auto;
  padding-inline: var(--bc-center-gutter, var(--bc-space-3));
}`;
