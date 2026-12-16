import { CONTENT_TYPES } from "@/admin/content-types";
import { RELEASE_TYPE_LABELS } from "@/content/release-names";
import { CONTENT_STATUS_CHOICES, type FilterChoice, type ListFilterSpec } from "./list-filter";

/** The usual sorts of a Content list: newest first, oldest first, A to Z. */
const CONTENT_SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "title", label: "Title A to Z" },
] as const satisfies readonly FilterChoice[];

/** Newest first, then oldest first, for lists of things added over time. */
const ADDED_SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
] as const satisfies readonly FilterChoice[];

/** Each list's filter bar: its search, status, own filters and sorts. Its first sort is the order its list function uses when none is chosen. */
export const LIST_FILTERS = {
  news: {
    search: { label: "Search titles" },
    status: [...CONTENT_STATUS_CHOICES, { value: "scheduled", label: "Scheduled" }],
    filters: [{ name: "tag", label: "Tag" }],
    sorts: CONTENT_SORTS,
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
    sorts: CONTENT_SORTS,
  },
  "photo-galleries": {
    search: { label: "Search titles" },
    status: CONTENT_STATUS_CHOICES,
    filters: [{ name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" }],
    sorts: CONTENT_SORTS,
  },
  "video-galleries": {
    search: { label: "Search titles" },
    status: CONTENT_STATUS_CHOICES,
    filters: [{ name: "year", label: "Year", pattern: /^\d{4}$/, inputMode: "numeric" }],
    sorts: CONTENT_SORTS,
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
    sorts: CONTENT_SORTS,
  },
  artists: {
    search: { label: "Search Artists" },
    sorts: [
      { value: "name", label: "Name A to Z" },
      { value: "newest", label: "Newest first" },
    ],
  },
  staff: {
    search: { label: "Search names and emails" },
    filters: [
      {
        name: "kind",
        label: "Account",
        choices: [
          { value: "owners", label: "Owners" },
          { value: "staff", label: "Staff with roles" },
        ],
      },
    ],
    sorts: [
      { value: "owners", label: "Owners first" },
      { value: "name", label: "Name A to Z" },
      { value: "newest", label: "Newest first" },
    ],
  },
  pages: {
    search: { label: "Search titles and addresses" },
    status: [
      { value: "live", label: "Published" },
      { value: "draft", label: "Never published" },
      { value: "changed", label: "Unpublished changes" },
      { value: "attention", label: "Needs attention" },
    ],
    sorts: [
      { value: "path", label: "Address A to Z" },
      { value: "title", label: "Title A to Z" },
    ],
  },
  media: {
    search: { label: "Search titles and file names" },
    filters: [
      {
        name: "type",
        label: "Type",
        choices: [
          { value: "image", label: "Images" },
          { value: "video", label: "Videos" },
          { value: "audio", label: "Audio" },
          { value: "file", label: "Other files" },
        ],
      },
      { name: "tag", label: "Tag" },
      { name: "tagged", label: "Tagged", choices: [{ value: "none", label: "Untagged only" }] },
      { name: "alt", label: "Alt text", choices: [{ value: "missing", label: "Needs alt text" }] },
      { name: "used", label: "Used", choices: [{ value: "no", label: "Not used anywhere" }] },
      { name: "year", label: "Year added", pattern: /^\d{4}$/, inputMode: "numeric" },
    ],
    sorts: CONTENT_SORTS,
  },
  fans: {
    search: { label: "Search emails" },
    filters: [
      {
        name: "newsletter",
        label: "Newsletter",
        choices: [
          { value: "yes", label: "Opted in" },
          { value: "no", label: "Not opted in" },
        ],
      },
    ],
    sorts: [...ADDED_SORTS, { value: "email", label: "Email A to Z" }],
  },
  press: {
    search: { label: "Search quotes and outlets" },
    sorts: [...ADDED_SORTS, { value: "outlet", label: "Outlet A to Z" }],
  },
  "presale-codes": {
    search: { label: "Search titles and codes" },
    filters: [
      {
        name: "showing",
        label: "Showing",
        choices: [
          { value: "now", label: "Showing now" },
          { value: "ended", label: "Ended" },
        ],
      },
    ],
    sorts: [...ADDED_SORTS, { value: "title", label: "Title A to Z" }],
  },
  enquiries: {
    search: { label: "Search reply emails and forms" },
    filters: [
      {
        name: "email",
        label: "Emailed",
        choices: [
          { value: "sent", label: "Sent" },
          { value: "failed", label: "Failed" },
          { value: "not emailed", label: "Not emailed" },
        ],
      },
    ],
    sorts: ADDED_SORTS,
  },
  "fan-stories": {
    search: { label: "Search titles and authors" },
    status: [
      { value: "pending", label: "Waiting for Approval" },
      { value: "approved", label: "Approved" },
      { value: "declined", label: "Declined" },
    ],
    sorts: ADDED_SORTS,
  },
  approvals: {
    filters: [{ name: "type", label: "Type", choices: Object.entries(CONTENT_TYPES).map(([value, type]) => ({ value, label: type.items })) }],
    sorts: [
      { value: "oldest", label: "Oldest first" },
      { value: "newest", label: "Newest first" },
    ],
  },
} as const satisfies Record<string, ListFilterSpec>;
