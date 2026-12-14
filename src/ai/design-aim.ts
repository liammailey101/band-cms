import { WorkspaceError } from "../admin/workspace-error";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import { FRAME_PATH } from "../page-builder/page-builder";
import type { StoredAim } from "../db/schema";
import type { StepComponent } from "./design-model";

type AimablePage = { path: string; draft: { components: StepComponent[] } };

/**
 * Click-to-aim (#212): the Designer points at a part of a Page in the
 * creator's preview (or picks it from a list) so the next suggestion is about
 * that part, such as "this banner: make it full width". The suggestion goes
 * to the model with the Component, where it is and its published class names.
 */

/** What the screen sends: a Component's id, and the published class of the part clicked inside it, if any. */
export type SentAim = { componentId: string; part?: string };

/** An aim checked against the Site's Pages as they are now. */
export type Aim = {
  path: string;
  componentId: string;
  type: string;
  /** What Designers call it, such as "Hero banner". */
  name: string;
  /** Its published class names (docs/site-css.md): what CSS for it targets. */
  classNames: string[];
  /** The published class of the part clicked, such as ".c-artist-hero__button", when it is one. */
  part: string | null;
};

/** Class names a published selector list names, such as ".c-section--none, .c-section--surface" → both. */
const classesIn = (selector: string) => [...selector.matchAll(/\.(c-[a-z0-9_-]+)/g)].map((m) => `.${m[1]}`);

/**
 * The Component aimed at, found on the Site's Pages, or a refusal if it is no
 * longer there (removed by hand since the preview loaded). A part that isn't
 * one of the Component's published classes is dropped: the Component alone is
 * still aimed at.
 */
export function aimAt(sent: SentAim, pages: AimablePage[], registry: ComponentRegistry = componentRegistry): Aim {
  for (const page of pages) {
    const component = page.draft.components.find((c) => c.id === sent.componentId);
    if (!component) continue;
    const definition = registry.get(component.type);
    const classNames = definition ? [...new Set(definition.classNames.flatMap((entry) => classesIn(entry.selector)))] : [];
    const part = sent.part ? `.${sent.part.replace(/^\./, "")}` : null;
    return {
      path: page.path,
      componentId: component.id,
      type: component.type,
      name: definition?.name ?? component.type,
      classNames,
      part: part && classNames.includes(part) ? part : null,
    };
  }
  throw new WorkspaceError("aim-not-found", "aim");
}

/** How a step's aim is listed with it, such as "Hero banner on /". */
export function aimLabel(aim: Pick<Aim, "name" | "path" | "part">) {
  return `${aim.name} ${where(aim.path)}${aim.part ? ` (${aim.part})` : ""}`;
}

const where = (path: string) => (path === FRAME_PATH ? "in the Site frame" : `on ${path}`);

/** What a step keeps of its aim. */
export function storedAim(aim: Aim): StoredAim {
  return { componentId: aim.componentId, name: aim.name, path: aim.path, part: aim.part };
}

/**
 * The parts the refining preview shows (the Site frame's Components, then
 * the home Page's), in order, to aim at from a list: by keyboard as well as
 * by clicking in the preview.
 */
export function aimableParts(pages: AimablePage[], registry: ComponentRegistry = componentRegistry) {
  return [FRAME_PATH, "/"].flatMap((path) =>
    (pages.find((page) => page.path === path)?.draft.components ?? []).map((component, i) => ({
      id: component.id,
      label: `${i + 1}. ${registry.get(component.type)?.name ?? component.type} ${where(path)}${component.parent !== undefined && component.parent !== null ? ", inside a layout" : ""}`,
    })),
  );
}
