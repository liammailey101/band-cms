import type { ComponentDefinition, SettingsField } from "./definition";
import type { RichTextBlock } from "./rich-text";
import { blocksFromText, textFromBlocks } from "./rich-text-format";

export type SettingsResult = { ok: true; props: Record<string, unknown> } | { ok: false; fields: string[] };

/**
 * A Component's settings from a posted form: each field read by its kind,
 * then checked against the Component's schema. A refusal names the first
 * field at fault, so the builder can point at it.
 */
export function settingsFromForm(definition: ComponentDefinition, form: FormData): SettingsResult {
  const raw: Record<string, unknown> = {};
  for (const field of definition.fields) raw[field.name] = readField(field, form.get(field.name));
  const parsed = definition.schema.safeParse(raw);
  if (parsed.success) return { ok: true, props: parsed.data };
  // Every field at fault, in the form's order; a problem not tied to one of its fields is put on the first.
  const names = definition.fields.map((f) => f.name);
  const atFault = new Set(parsed.error.issues.map((issue) => issue.path[0]).map((name) => (typeof name === "string" && names.includes(name) ? name : names[0])));
  return { ok: false, fields: names.filter((name) => atFault.has(name)) };
}

/**
 * Form values for a Component's saved settings, to fill its settings form.
 * Settings saved before the Component's schema changed may no longer fit it;
 * the form then starts from the Component's defaults rather than failing.
 */
export function settingsToForm(definition: ComponentDefinition, props: Record<string, unknown>): Record<string, string> {
  const parsed = definition.schema.safeParse(props);
  const saved: Record<string, unknown> = parsed.success ? parsed.data : definition.defaults;
  const values: Record<string, string> = {};
  for (const field of definition.fields) {
    const value = saved[field.name];
    switch (field.kind) {
      case "checkbox":
        if (value === true) values[field.name] = "on";
        break;
      case "rich-text":
        values[field.name] = textFromBlocks((value as RichTextBlock[] | undefined) ?? []);
        break;
      default:
        values[field.name] = value === undefined || value === null ? "" : String(value);
    }
  }
  return values;
}

function readField(field: SettingsField, value: FormDataEntryValue | null): unknown {
  const text = typeof value === "string" ? value : "";
  switch (field.kind) {
    case "checkbox":
      return text === "on" || text === "true";
    case "number":
      return text.trim() === "" ? undefined : Number(text);
    case "rich-text":
      return blocksFromText(text);
    case "select":
      // A choice left out of the form (one added since it was made) takes the schema's default.
      return value === null ? undefined : text;
    default:
      return text;
  }
}
