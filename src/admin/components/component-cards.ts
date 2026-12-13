import {
  AlignLeftIcon,
  HeadphonesIcon,
  BadgeCheckIcon,
  CalendarDaysIcon,
  ClapperboardIcon,
  ListIcon,
  TimerIcon,
  CodeIcon,
  Disc3Icon,
  DownloadIcon,
  ImageIcon,
  ImagesIcon,
  LayoutTemplateIcon,
  MailIcon,
  MegaphoneIcon,
  NavigationIcon,
  UndoIcon,
  MessageSquareIcon,
  MicVocalIcon,
  MousePointerClickIcon,
  MusicIcon,
  NewspaperIcon,
  PanelBottomIcon,
  PanelTopIcon,
  PuzzleIcon,
  ScaleIcon,
  SearchIcon,
  Share2Icon,
  SparklesIcon,
  TicketIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import type { ComponentDefinition } from "../../components/definition";
import { settingsToForm } from "../../components/settings";
import { readableText } from "../../components/rich-text-links";
import { blocksFromText, textsOf } from "../../components/rich-text-format";

/**
 * How the Page builder shows each Component in its list (issue #60): an icon
 * tile for its kind, and a one-line summary of what it holds.
 * The first prefix that a type starts with wins.
 */
export const ICONS: [prefix: string, icon: LucideIcon][] = [
  ["gig-", CalendarDaysIcon],
  ["news-", NewspaperIcon],
  ["release-", Disc3Icon],
  ["photo-gallery", ImagesIcon],
  ["video-gallery", ClapperboardIcon],
  ["video-picks", ClapperboardIcon],
  ["song-", MusicIcon],
  ["audio-player", HeadphonesIcon],
  ["fan-invite", TicketIcon],
  ["presale-", TicketIcon],
  ["membership-", BadgeCheckIcon],
  ["fan-", UsersIcon],
  ["artist-", MicVocalIcon],
  ["lineup-", UsersIcon],
  ["press-", MegaphoneIcon],
  ["booking-", MailIcon],
  ["tech-", AlignLeftIcon],
  ["downloads", DownloadIcon],
  ["mailing-", MailIcon],
  ["enquiry-", MessageSquareIcon],
  ["hero-", SparklesIcon],
  ["image", ImageIcon],
  ["section", LayoutTemplateIcon],
  ["columns", LayoutTemplateIcon],
  ["spacer", LayoutTemplateIcon],
  ["divider", LayoutTemplateIcon],
  ["button", MousePointerClickIcon],
  ["call-to-action", MegaphoneIcon],
  ["breadcrumbs", NavigationIcon],
  ["back-link", UndoIcon],
  ["embed", CodeIcon],
  ["rich-text", AlignLeftIcon],
  ["header", PanelTopIcon],
  ["announcement-", MegaphoneIcon],
  ["footer", PanelBottomIcon],
  ["page-content", LayoutTemplateIcon],
  ["site-search", SearchIcon],
  ["search-", SearchIcon],
  ["social-", Share2Icon],
  ["legal-", ScaleIcon],
  ["link-list", ListIcon],
  ["countdown", TimerIcon],
];

export function componentIcon(type: string): LucideIcon {
  return ICONS.find(([prefix]) => type.startsWith(prefix))?.[1] ?? PuzzleIcon;
}

const SUMMARY_LENGTH = 90;

/** The first words the Designer typed into the Component (a heading, its text), else what the Component is. */
export function componentSummary(definition: ComponentDefinition, props: Record<string, unknown>): string {
  const values = settingsToForm(definition, props);
  const typed = definition.fields
    .filter((field) => field.kind === "text" || field.kind === "textarea" || field.kind === "rich-text")
    // Rich text's marks (headings, lists, quotes, photos, link addresses) are how it is typed, not what it says.
    .map((field) => values[field.name] && (field.kind === "rich-text" ? blocksFromText(values[field.name]).flatMap(textsOf).map(readableText).join(" ") : values[field.name]).replace(/\s+/g, " ").trim())
    .find(Boolean);
  if (!typed) return definition.description;
  return typed.length > SUMMARY_LENGTH ? `${typed.slice(0, SUMMARY_LENGTH - 1).trimEnd()}…` : typed;
}
