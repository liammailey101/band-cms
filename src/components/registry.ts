import type { ComponentDefinition } from "./definition";
import { imageComponent } from "./image";
import { richTextComponent } from "./rich-text";

/** A set of Component types, by stored type name. */
export class ComponentRegistry {
  private readonly byType = new Map<string, ComponentDefinition>();

  constructor(definitions: ComponentDefinition[]) {
    for (const definition of definitions) {
      if (this.byType.has(definition.type)) throw new Error(`Component type ${definition.type} registered twice`);
      this.byType.set(definition.type, definition);
    }
  }

  get(type: string) {
    return this.byType.get(type) ?? null;
  }

  all() {
    return [...this.byType.values()];
  }
}

/** The Component library. To add a Component, define it (see definition.ts) and list it here; nothing else changes. */
export const componentRegistry = new ComponentRegistry([richTextComponent, imageComponent]);
