import { RELEASE_MESSAGES } from "@/admin/forms/messages";
import type { SettingsField } from "@/components/definition";
import { textFromBlocks } from "@/components/rich-text-format";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import type { RichTextBlock } from "@/components/rich-text";
import { RELEASE_TYPE_LABELS, STREAMING_SERVICE_LABELS } from "@/content/release-names";
import type { ReleaseDraftInput } from "@/content/releases";
import { releaseType, STREAMING_SERVICES, type ReleaseDraft } from "@/db/schema";
import { field } from "./request-context";

/**
 * The Release form, built from the same fields as Component settings (so it
 * gets the same labels, hints, media picker and error handling), in three
 * parts around the tracklist editor.
 */
export const RELEASE_FIELDS = {
  about: [
    { name: "title", label: "Title", kind: "text", check: "title", count: "title" },
    { name: "type", label: "Kind", kind: "select", options: releaseType.enumValues.map((value) => ({ value, label: RELEASE_TYPE_LABELS[value] })) },
    { name: "releaseDate", label: "Release date", kind: "date", check: "requiredDate", messages: RELEASE_MESSAGES, hint: "The day it came out, or comes out. It shows on Sites once published, even before then." },
    { name: "label", label: "Record label", kind: "text", check: "optionalName", count: "name", hint: "Optional." },
    { name: "artwork", label: "Artwork", kind: "media", accept: "image", hint: "Optional. Its alt text comes from the media library." },
  ],
  links: [
    { name: "smartLink", label: "Smart link", kind: "url", check: "link", messages: RELEASE_MESSAGES, hint: "Optional: one https link that sends fans to their own streaming service. Listen buttons use it where set." },
    { name: "preSaveLink", label: "Pre-save link", kind: "url", check: "link", messages: RELEASE_MESSAGES, hint: "Optional: shown as Pre-save until the release date." },
    ...STREAMING_SERVICES.map((service): SettingsField => ({ name: `stream-${service}`, label: STREAMING_SERVICE_LABELS[service], kind: "url", check: "link", messages: RELEASE_MESSAGES, hint: "Optional." })),
    { name: "buyLinks", label: "Where to buy", kind: "textarea", hint: "One per line, as Name | https://address, such as Vinyl | https://shop.example/lp." },
  ],
  more: [
    { name: "story", label: "Story", kind: "rich-text", hint: `The story behind it. ${RICH_TEXT_HINT}` },
    { name: "personnel", label: "Personnel", kind: "textarea", hint: "One per line, as Name | role, such as Feargal Sharkey | vocals." },
    { name: "credits", label: "Other credits", kind: "textarea", hint: "Optional, such as Produced by Roger Bechirian." },
    { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
  ],
} satisfies Record<string, SettingsField[]>;

/** A Release's saved values as the form shows them. */
export function releaseFormValues(draft: ReleaseDraft | null): Record<string, string> {
  if (!draft) return { type: "album" };
  return {
    title: draft.title,
    type: draft.type,
    releaseDate: draft.releaseDate,
    label: draft.label,
    artwork: draft.artwork ?? "",
    smartLink: draft.smartLink ?? "",
    preSaveLink: draft.preSaveLink ?? "",
    ...Object.fromEntries(STREAMING_SERVICES.map((service) => [`stream-${service}`, draft.streamingLinks[service] ?? ""])),
    buyLinks: draft.buyLinks.map((link) => `${link.label} | ${link.url}`).join("\n"),
    story: textFromBlocks(draft.story as RichTextBlock[]),
    personnel: draft.personnel.map((person) => `${person.name} | ${person.role}`).join("\n"),
    credits: draft.credits,
    slug: draft.slug,
  };
}

/** The posted Release form, as the Release functions take it. Track rows arrive in order as repeated fields. */
export function releaseInput(form: FormData): ReleaseDraftInput {
  const all = (name: string) => form.getAll(name).map((value) => (typeof value === "string" ? value : ""));
  const [titles, lengths, lyrics, audio, audioParts] = [all("trackTitle"), all("trackLength"), all("trackLyrics"), all("trackAudio"), all("trackAudioPart")];
  return {
    title: field(form, "title"),
    slug: field(form, "slug"),
    type: field(form, "type"),
    releaseDate: field(form, "releaseDate"),
    label: field(form, "label"),
    artwork: field(form, "artwork"),
    tracks: titles.map((title, i) => ({ title, length: lengths[i] ?? "", lyrics: lyrics[i] ?? "", audio: audio[i] ?? "", audioPart: audioParts[i] ?? "" })),
    streamingLinks: Object.fromEntries(STREAMING_SERVICES.map((service) => [service, field(form, `stream-${service}`)])),
    buyLinks: field(form, "buyLinks"),
    smartLink: field(form, "smartLink"),
    preSaveLink: field(form, "preSaveLink"),
    story: field(form, "story"),
    credits: field(form, "credits"),
    personnel: field(form, "personnel"),
  };
}
