import type { ReactNode } from "react";
import { z } from "zod";
import { defineComponent } from "./definition";
import { PAGE_CONTENT_TYPE } from "./page-tree";

/**
 * Layout Components (CONTEXT.md: Layout Component): section and columns, the
 * only Components that hold others, plus spacer and divider to space them
 * out. And page-content, the Site frame's place for each Page's own
 * Components, which is the Page's `<main>` landmark.
 */

/* ---------- Section ---------- */

const sectionSchema = z.object({
  heading: z.string().trim().max(200),
  background: z.enum(["none", "surface", "primary"]),
  width: z.enum(["content", "wide", "full"]),
});
type SectionProps = z.infer<typeof sectionSchema>;

/** A band across the Page holding other Components, with an optional heading and background. */
export function Section({ heading, background, width, slots }: SectionProps & { slots: ReactNode[] }) {
  return (
    <section className={`c-section c-section--${background} c-section--${width}`}>
      <div className="c-section__inner">
        {heading ? <h2 className="c-section__heading">{heading}</h2> : null}
        {slots[0]}
      </div>
    </section>
  );
}

export const sectionComponent = defineComponent<SectionProps>({
  type: "section",
  name: "Section",
  description: "A band across the Page that holds other Components, with an optional heading and background colour.",
  schema: sectionSchema,
  defaults: { heading: "", background: "none", width: "wide" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "background",
      label: "Background",
      kind: "select",
      options: [
        { value: "none", label: "None" },
        { value: "surface", label: "Surface colour" },
        { value: "primary", label: "Primary colour" },
      ],
    },
    {
      name: "width",
      label: "Width of its contents",
      kind: "select",
      options: [
        { value: "content", label: "Text width" },
        { value: "wide", label: "Wide" },
        { value: "full", label: "Full width of the window" },
      ],
    },
  ],
  container: { slots: () => 1, holdsLayouts: true },
  classNames: [
    { selector: ".c-section", description: "Section: the whole band" },
    { selector: ".c-section--none, .c-section--surface, .c-section--primary", description: "Section: its background" },
    { selector: ".c-section--content, .c-section--wide, .c-section--full", description: "Section: how wide its contents go" },
    { selector: ".c-section__inner", description: "Section: its contents" },
    { selector: ".c-section__heading", description: "Section: its heading" },
  ],
  css: `.c-section {
  padding-block: var(--bc-space-4);
}
.c-section--surface {
  background: var(--bc-color-surface);
}
.c-section--primary {
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  --bc-heading-ink: currentColor;
}
.c-section--primary a {
  color: inherit;
}
.c-section__inner {
  max-width: var(--bc-content-width);
  margin-inline: auto;
}
.c-section--content .c-section__inner {
  max-width: 70ch;
}
.c-section--full .c-section__inner {
  max-width: none;
}
.c-section__heading {
  margin-block-end: var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}`,
  render: Section,
});

/* ---------- Columns ---------- */

const columnsSchema = z.object({
  count: z.enum(["2", "3", "4"]),
  widths: z.enum(["equal", "wide-first", "wide-last", "fit-first"]),
});
type ColumnsProps = z.infer<typeof columnsSchema>;

/** Two to four columns side by side, stacked one above another on narrow screens. */
export function Columns({ count, widths, slots }: ColumnsProps & { slots: ReactNode[] }) {
  return (
    <div className={`c-columns c-columns--${count} c-columns--${widths}`}>
      {slots.map((contents, i) => (
        <div key={i} className="c-columns__column">
          {contents}
        </div>
      ))}
    </div>
  );
}

export const columnsComponent = defineComponent<ColumnsProps>({
  type: "columns",
  name: "Columns",
  description: "Two to four columns side by side, each holding other Components. They stack on phones.",
  schema: columnsSchema,
  defaults: { count: "2", widths: "equal" },
  fields: [
    {
      name: "count",
      label: "Columns",
      kind: "select",
      options: [
        { value: "2", label: "2" },
        { value: "3", label: "3" },
        { value: "4", label: "4" },
      ],
      hint: "With fewer columns, the contents of any removed column move into the last one.",
    },
    {
      name: "widths",
      label: "Widths",
      kind: "select",
      options: [
        { value: "equal", label: "All the same" },
        { value: "wide-first", label: "First column twice as wide" },
        { value: "wide-last", label: "Last column twice as wide" },
        { value: "fit-first", label: "First column as wide as what it holds (such as artwork)" },
      ],
    },
  ],
  container: { slots: ({ count }) => Number(count), holdsLayouts: false },
  classNames: [
    { selector: ".c-columns", description: "Columns: the row of columns" },
    { selector: ".c-columns--2, .c-columns--3, .c-columns--4", description: "Columns: how many" },
    { selector: ".c-columns--equal, .c-columns--wide-first, .c-columns--wide-last, .c-columns--fit-first", description: "Columns: their widths" },
    { selector: ".c-columns__column", description: "Columns: one column" },
  ],
  css: `.c-columns {
  display: grid;
  gap: var(--bc-space-3);
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto;
}
.c-columns__column {
  min-width: 0;
}
@media (min-width: 48em) {
  .c-columns--2 { grid-template-columns: 1fr 1fr; }
  .c-columns--3 { grid-template-columns: repeat(3, 1fr); }
  .c-columns--4 { grid-template-columns: repeat(4, 1fr); }
  .c-columns--2.c-columns--wide-first { grid-template-columns: 2fr 1fr; }
  .c-columns--2.c-columns--wide-last { grid-template-columns: 1fr 2fr; }
  .c-columns--3.c-columns--wide-first { grid-template-columns: 2fr 1fr 1fr; }
  .c-columns--3.c-columns--wide-last { grid-template-columns: 1fr 1fr 2fr; }
  .c-columns--4.c-columns--wide-first { grid-template-columns: 2fr 1fr 1fr 1fr; }
  .c-columns--4.c-columns--wide-last { grid-template-columns: 1fr 1fr 1fr 2fr; }
  .c-columns--2.c-columns--fit-first { grid-template-columns: auto 1fr; }
  .c-columns--3.c-columns--fit-first { grid-template-columns: auto 1fr 1fr; }
  .c-columns--4.c-columns--fit-first { grid-template-columns: auto 1fr 1fr 1fr; }
}`,
  render: Columns,
});

/* ---------- Spacer ---------- */

const spacerSchema = z.object({ size: z.enum(["small", "medium", "large"]) });
type SpacerProps = z.infer<typeof spacerSchema>;

export function Spacer({ size }: SpacerProps) {
  return <div className={`c-spacer c-spacer--${size}`} aria-hidden="true" />;
}

export const spacerComponent = defineComponent<SpacerProps>({
  type: "spacer",
  name: "Spacer",
  description: "Empty space between Components.",
  schema: spacerSchema,
  defaults: { size: "medium" },
  fields: [
    {
      name: "size",
      label: "Size",
      kind: "select",
      options: [
        { value: "small", label: "Small" },
        { value: "medium", label: "Medium" },
        { value: "large", label: "Large" },
      ],
    },
  ],
  classNames: [
    { selector: ".c-spacer", description: "Spacer: the empty space" },
    { selector: ".c-spacer--small, .c-spacer--medium, .c-spacer--large", description: "Spacer: its size" },
  ],
  css: `.c-spacer--small { height: var(--bc-space-2); }
.c-spacer--medium { height: var(--bc-space-4); }
.c-spacer--large { height: var(--bc-space-6); }`,
  render: Spacer,
});

/* ---------- Divider ---------- */

const dividerSchema = z.object({ width: z.enum(["content", "wide", "full"]) });
type DividerProps = z.infer<typeof dividerSchema>;

export function Divider({ width }: DividerProps) {
  return <hr className={`c-divider c-divider--${width}`} />;
}

export const dividerComponent = defineComponent<DividerProps>({
  type: "divider",
  name: "Divider",
  description: "A line between Components.",
  schema: dividerSchema,
  defaults: { width: "wide" },
  fields: [
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "content", label: "Text width" },
        { value: "wide", label: "Wide" },
        { value: "full", label: "Full width of the window" },
      ],
    },
  ],
  classNames: [
    { selector: ".c-divider", description: "Divider: the line" },
    { selector: ".c-divider--content, .c-divider--wide, .c-divider--full", description: "Divider: its width" },
  ],
  css: `.c-divider {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  border: 0;
  border-block-start: 1px solid currentColor;
  opacity: 0.4;
}
.c-divider--content { max-width: 70ch; }
.c-divider--full { max-width: none; }`,
  render: Divider,
});

/* ---------- Page content (Site frame only) ---------- */

const pageContentSchema = z.object({});
type PageContentProps = z.infer<typeof pageContentSchema>;

/** Where each Page's own Components show inside the Site frame: the Page's main landmark, which the skip link jumps to. */
export function PageContent({ slots }: PageContentProps & { slots: ReactNode[] }) {
  return (
    <main id="main" className="c-page-content" tabIndex={-1}>
      {slots[0]}
    </main>
  );
}

export const pageContentComponent = defineComponent<PageContentProps>({
  type: PAGE_CONTENT_TYPE,
  name: "Page content",
  description: "Where each Page's own Components show. Put the header above it and the footer below.",
  schema: pageContentSchema,
  defaults: {},
  fields: [],
  frame: "fixed",
  container: { slots: () => 1, holdsLayouts: true },
  classNames: [{ selector: ".c-page-content", description: "Page content: each Page's own Components (the main landmark)" }],
  css: `.c-page-content {
  display: block;
  background: var(--bc-color-content-background);
  min-height: 50vh;
}
.c-page-content:focus {
  outline: none;
}`,
  render: PageContent,
});
