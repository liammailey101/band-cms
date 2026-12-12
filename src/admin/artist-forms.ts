import { LINEUP_MESSAGES, PRESALE_MESSAGES, PRESS_MESSAGES } from "@/admin/forms/messages";
import type { SettingsField } from "@/components/definition";
import type { ArtistProfile, ArtistProfileInput } from "@/content/artist-profile";
import type { LineupMember, LineupMemberInput } from "@/content/lineup";
import type { PressQuote, PressQuoteInput } from "@/content/press";
import type { PresaleCode, PresaleCodeInput } from "@/fans/presale-codes";
import { textFromBlocks } from "@/components/rich-text-format";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import { field } from "./request-context";

/**
 * The admin forms for an Artist's profile, Line-up members, press quotes and presale codes:
 * their fields (src/admin/components/settings-fields.tsx), the values they
 * start with, and what they post.
 */

const all = (form: FormData, name: string) => form.getAll(name).map((value) => (typeof value === "string" ? value : ""));

export const PROFILE_FIELDS: SettingsField[] = [
  { name: "shortBio", label: "Short bio", kind: "textarea", hint: "A sentence or two, up to 500 characters, for heroes and summaries." },
  { name: "longBio", label: "Long bio", kind: "rich-text", hint: RICH_TEXT_HINT },
  { name: "genre", label: "Genre", kind: "text", hint: "Optional, such as Punk / new wave." },
  { name: "logo", label: "Logo", kind: "media", accept: "image", hint: "Optional. It needs alt text, such as the Artist's name." },
  { name: "socialLinks", label: "Social links", kind: "textarea", hint: "One https address per line, such as https://www.instagram.com/yourband. Each is named by its site." },
  { name: "supporterLinks", label: "Supporter links", kind: "textarea", hint: "Ways fans can support you, one per line as Name | https://address, such as Ko-fi | https://ko-fi.com/yourband." },
];

export const EPK_FIELDS: SettingsField[] = [
  { name: "techRider", label: "Tech rider", kind: "media", accept: "file", hint: "Optional: a PDF from the media library." },
  { name: "bookingName", label: "Booking contact name", kind: "text", hint: "Optional, such as the agent or management company." },
  { name: "bookingEmail", label: "Booking email", kind: "text" },
  { name: "bookingPhone", label: "Booking phone", kind: "text" },
];

export function profileFormValues(profile: ArtistProfile): Record<string, string> {
  return {
    shortBio: profile.shortBio,
    longBio: textFromBlocks(profile.longBio),
    genre: profile.genre,
    logo: profile.logo ?? "",
    socialLinks: profile.socialLinks.map((l) => l.url).join("\n"),
    supporterLinks: profile.supporterLinks.map((l) => `${l.label} | ${l.url}`).join("\n"),
    techRider: profile.techRider ?? "",
    bookingName: profile.booking.name,
    bookingEmail: profile.booking.email,
    bookingPhone: profile.booking.phone,
  };
}

export function profileInput(form: FormData): ArtistProfileInput {
  return {
    shortBio: field(form, "shortBio"),
    longBio: field(form, "longBio"),
    genre: field(form, "genre"),
    logo: field(form, "logo"),
    heroImages: all(form, "heroImages"),
    socialLinks: field(form, "socialLinks"),
    supporterLinks: field(form, "supporterLinks"),
    pressPhotos: all(form, "pressPhotos"),
    techRider: field(form, "techRider"),
    bookingName: field(form, "bookingName"),
    bookingEmail: field(form, "bookingEmail"),
    bookingPhone: field(form, "bookingPhone"),
  };
}

export const MEMBER_FIELDS: SettingsField[] = [
  { name: "name", label: "Name", kind: "text", check: "name", count: "name" },
  { name: "role", label: "Role", kind: "text", check: "name", messages: LINEUP_MESSAGES, count: "name", hint: "Such as Vocals or Bass, backing vocals." },
  { name: "photo", label: "Photo", kind: "media", accept: "image", hint: "It needs alt text and a tag." },
  { name: "bio", label: "Bio", kind: "textarea", hint: "Optional, up to 5,000 characters." },
  { name: "current", label: "In the current line-up (untick for a past member)", kind: "checkbox" },
];

export function memberFormValues(member: LineupMember | null): Record<string, string> {
  if (!member) return { current: "on" };
  return { name: member.name, role: member.role, photo: member.photo ?? "", bio: member.bio, current: member.current ? "on" : "" };
}

export function memberInput(form: FormData): LineupMemberInput {
  return { name: field(form, "name"), role: field(form, "role"), photo: field(form, "photo"), bio: field(form, "bio"), current: field(form, "current") === "on" };
}

export const PRESS_FIELDS: SettingsField[] = [
  { name: "outlet", label: "Outlet", kind: "text", check: "name", count: "name", hint: "Who said it, such as NME or a writer's name." },
  { name: "quote", label: "Quote", kind: "textarea", hint: "Up to 1,000 characters, without quotation marks." },
  { name: "link", label: "Article link", kind: "url", check: "link", messages: PRESS_MESSAGES, hint: "Optional: a web address, such as https://www.nme.com/review." },
  { name: "date", label: "Date", kind: "date", check: "date", messages: PRESS_MESSAGES, hint: "Optional: when it was published." },
];

export function pressFormValues(quote: PressQuote | null): Record<string, string> {
  if (!quote) return {};
  return { outlet: quote.outlet, quote: quote.quote, link: quote.link ?? "", date: quote.date ?? "" };
}

export function pressInput(form: FormData): PressQuoteInput {
  return { outlet: field(form, "outlet"), quote: field(form, "quote"), link: field(form, "link"), date: field(form, "date") };
}

export const PRESALE_FIELDS: SettingsField[] = [
  { name: "title", label: "What it's for", kind: "text", check: "name", messages: PRESALE_MESSAGES, count: "name", hint: "Such as Belfast Ulster Hall presale." },
  { name: "code", label: "Code", kind: "text", hint: "What Fans type in at the ticket shop." },
  { name: "details", label: "Details", kind: "textarea", hint: "Optional: when the presale opens, ticket limits and so on." },
  { name: "link", label: "Ticket link", kind: "url", check: "link", messages: PRESALE_MESSAGES, hint: "Optional: the web address where Fans use the code." },
  { name: "showUntil", label: "Last day shown", kind: "date", check: "requiredDate", messages: PRESALE_MESSAGES, hint: "Fans stop seeing it after this day." },
];

export function presaleFormValues(code: PresaleCode | null): Record<string, string> {
  if (!code) return {};
  return { title: code.title, code: code.code, details: code.details, link: code.link ?? "", showUntil: code.showUntil ?? "" };
}

export function presaleInput(form: FormData): PresaleCodeInput {
  return { title: field(form, "title"), code: field(form, "code"), details: field(form, "details"), link: field(form, "link"), showUntil: field(form, "showUntil") };
}
