import { RELEASE_TYPE_LABELS } from "@/content/release-names";
import { CONTENT_STATUS_CHOICES, type FilterChoice, type ListFilterSpec } from "./list-filter";

/** The usual sorts of a Content list: newest first, oldest first, A to Z. */
const NEWEST_FIRST = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title A to Z" },
] as const satisfies readonly FilterChoice[];

/** Each list's filter bar: its search, status, own filters and sorts. */
export const LIST_FILTERS = {
  news: {
    search: { label: "Search titles" },
    status: [...CONTENT_STATUS_CHOICES, { value: "scheduled", label: "Scheduled" }],
    filters: [{ name: "tag", label: "Tag" }],
    sorts: NEWEST_FIRST,
  },
  gigs: {
    search: { label: "Search venues and cities" },
    status: CONTENT_STATUS_CHOICES,
    filters: [
      { name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" },
      { name: "venue", label: "Venue" },
    ],
    sorts: [
      { value: "newest", label: "Latest date first" },
      { value: "oldest", label: "Earliest date first" },
    ],
  },
  releases: {
    search: { label: "Search titles" },
    status: CONTENT_STATUS_CHOICES,
    filters: [
      { name: "type", label: "Type", choices: Object.entries(RELEASE_TYPE_LABELS).map(([value, label]) => ({ value, label })) },
      { name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" },
    ],
    sorts: NEWEST_FIRST,
  },
  "photo-galleries": {
    search: { label: "Search titles" },
    status: CONTENT_STATUS_CHOICES,
    filters: [{ name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" }],
    sorts: NEWEST_FIRST,
  },
  "video-galleries": {
    search: { label: "Search titles" },
    status: CONTENT_STATUS_CHOICES,
    filters: [{ name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" }],
    sorts: NEWEST_FIRST,
  },
  songs: {
    search: { label: "Search titles and writers" },
    status: CONTENT_STATUS_CHOICES,
    filters: [
      {
        name: "lyrics",
        label: "Lyrics",
        choices: [
          { value: "with", label: "With lyrics" },
          { value: "without", label: "Without lyrics" },
        ],
      },
    ],
    sorts: [
      { value: "title", label: "Title A to Z" },
      { value: "newest", label: "Newest first" },
      { value: "oldest", label: "Oldest first" },
    ],
  },
} as const satisfies Record<string, ListFilterSpec>;

export type FilteredList = keyof typeof LIST_FILTERS;
