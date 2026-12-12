import type { ProblemMessages } from "@/admin/forms/problems";
import type { SettingsField } from "@/components/definition";
import { GIG_STATUS_LABELS } from "@/content/gig-names";
import type { GigDraft } from "@/db/schema";
import { gigStatus } from "@/db/schema";

/** The Gig form's own wording for the shared rules' problems: used by the server's checks too (src/content/gigs.ts). */
export const GIG_MESSAGES = { "date-invalid": "gig-date-invalid", "name-missing": "gig-venue-missing" } as const satisfies ProblemMessages;

/** The Gig form, built from the same fields as Component settings, so it gets the same labels, hints and error handling. */
export const GIG_FIELDS: SettingsField[] = [
  { name: "date", label: "Date", kind: "date", check: "requiredDate", messages: GIG_MESSAGES, warn: "far-future" },
  { name: "time", label: "Time on stage (UK time)", kind: "time", hint: "Optional." },
  { name: "venue", label: "Venue", kind: "text", check: "name", messages: GIG_MESSAGES, count: "name" },
  { name: "city", label: "City", kind: "text", check: "optionalName", count: "name" },
  { name: "country", label: "Country", kind: "text", check: "optionalName", count: "name" },
  {
    name: "status",
    label: "Tickets",
    kind: "select",
    options: gigStatus.enumValues.map((value) => ({ value, label: GIG_STATUS_LABELS[value] })),
  },
  { name: "ticketUrl", label: "Ticket link", kind: "text", check: "link", hint: "A web address, such as https://tickets.example.com/gig. A Tickets button shows while tickets are on sale." },
  { name: "supportActs", label: "Support acts", kind: "textarea", hint: "One per line." },
  { name: "setList", label: "Set list", kind: "textarea", hint: "One song per line, in the order played." },
  { name: "galleryUrl", label: "Photo gallery link", kind: "text", hint: "Optional: a path on the Site, such as /photos/belfast-1979, or an https address." },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the date and venue." },
];

/** A Gig's saved values as the form shows them. */
export function gigFormValues(draft: GigDraft | null): Record<string, string> {
  if (!draft) return { status: "on-sale" };
  return {
    date: draft.date,
    time: draft.time ?? "",
    venue: draft.venue,
    city: draft.city,
    country: draft.country,
    status: draft.status,
    ticketUrl: draft.ticketUrl ?? "",
    supportActs: draft.supportActs.join("\n"),
    setList: draft.setList.join("\n"),
    galleryUrl: draft.galleryUrl ?? "",
    slug: draft.slug,
  };
}

/** The posted Gig form, as the Gig functions take it. */
export function gigInput(field: (name: string) => string) {
  return {
    slug: field("slug"),
    date: field("date"),
    time: field("time"),
    venue: field("venue"),
    city: field("city"),
    country: field("country"),
    ticketUrl: field("ticketUrl"),
    status: field("status"),
    supportActs: field("supportActs"),
    setList: field("setList"),
    galleryUrl: field("galleryUrl"),
  };
}
