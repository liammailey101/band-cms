import { notFound } from "next/navigation";
import { MAX_BULK_ITEMS } from "./bulk-limits";
import { MAX_PRICED_SITES } from "../billing/pricing";

/**
 * A request the Workspace cannot carry out, such as an Artist with no name, a
 * Site address already in use, or an action the Staff member's role forbids. Also thrown for an Artist that is not in this
 * Workspace, so another Workspace's Artists look exactly like ones that do not
 * exist. Its code travels in the query string; the screen shows the message.
 */
export class WorkspaceError extends Error {
  constructor(
    readonly code: WorkspaceErrorCode,
    /** The form field at fault, so the screen can mark it and move focus there. */
    readonly field?: string,
    /** A detail the screen can add to the message, such as the line of CSS at fault. */
    readonly detail?: string,
  ) {
    super(WORKSPACE_ERROR_MESSAGES[code]);
  }
}

/** Every message the admin screens may show for a refused request, by code. */
export const WORKSPACE_ERROR_MESSAGES = {
  "artist-not-found": "That Artist is not in this Workspace.",
  "page-size-invalid": "Choose one of the page sizes offered.",
  "name-missing": "Give it a name.",
  "title-missing": "Enter a title.",
  "title-too-long": "Titles must be 120 characters or fewer.",
  "seo-title-too-long": "Search titles must be 60 characters or fewer.",
  "seo-description-too-long": "Search descriptions must be 160 characters or fewer.",
  "link-invalid": "Enter a full web address starting https://, such as https://tickets.example.com/gig.",
  "date-invalid": "Enter a real date.",
  "date-missing": "Enter a date.",
  "name-too-long": "Names must be 200 characters or fewer.",
  "address-invalid":
    "An address can use only letters, numbers and hyphens, must start and end with a letter or number, and must be 63 characters or fewer.",
  "address-reserved": "That address is reserved for Band CMS itself. Choose another.",
  "address-taken": "That address is already in use. Choose another.",
  "email-invalid": "Enter a valid email address.",
  "mailing-key-invalid": "That API key didn't work. Check you copied all of it, from the right account.",
  "mailing-service-unavailable": "The mailing list service didn't answer. Try again in a few minutes.",
  "mailing-provider-invalid": "Choose Mailchimp or Kit.",
  "mailing-not-connected": "Connect a Mailchimp or Kit account first.",
  "mailing-list-not-found": "That list isn't in the connected account any more. Pick another.",
  "redirect-invalid":
    "A redirect can't be used. Write each as the old address, |, then where it goes: an address on the Site, an https address, or a Content type such as news (with {slug} in the old address). {name} stands for one part and a final * for the rest; the new address can use only those.",
  "redirects-too-long": "That is too many redirects: keep to 1,000 lines and 100,000 characters.",
  "legal-too-long": "That is too long: the name can be up to 200 characters, the email 320, the postal address 500 and other services 2,000.",
  "already-staff": "That person already has a Staff account in this Workspace.",
  "staff-not-found": "That person is not Staff of this Workspace.",
  "role-invalid": "Roles are Designer, Editor or Artist contributor.",
  "contributors-off": "Turn on Artist contributors for this Artist before giving anyone that role.",
  "owner-needs-no-roles": "Workspace owners can already do everything, so they need no roles.",
  "owner-cannot-be-removed": "A Workspace owner cannot be removed.",
  "not-permitted": "Your role on this Artist does not allow that.",
  "item-not-found": "That item is not in this Artist's Content.",
  "nothing-to-approve": "There are no unpublished changes to approve.",
  "approval-not-found": "That Draft is no longer waiting for Approval.",
  "note-missing": "Say what needs changing, so the contributor knows.",
  "media-live-needs-staff": "Only your own uploads that no live Site shows yet can be changed or deleted. Ask an Editor.",
  "note-too-long": "Notes must be 2,000 characters or fewer.",
  "site-not-found": "That Site is not in this Workspace.",
  "page-not-found": "That Page is not on this Site.",
  "path-invalid":
    "A Page address can use only lower-case letters, numbers and hyphens, with / between parts, and must be 200 characters or fewer.",
  "path-taken": "Another Page on this Site already uses that address.",
  "home-path-fixed": "The home Page always lives at the Site's main address.",
  "component-type-unknown": "That Component is not in the library.",
  "component-not-allowed": "That Component shows a Content item, so it belongs only on that kind of Detail layout.",
  "component-fixed": "Every Site frame has the place where each Page's own Components go. You can move it, but not add or remove it.",
  "component-frame-only": "That Component is part of the Site frame, shown around every Page. Add it on the Site frame, not inside a layout Component.",
  "component-once": "The Site frame already has that Component. Each Site has only one.",
  "component-not-a-layout": "Only layout Components (sections and columns) can hold other Components.",
  "layout-not-allowed-here": "A section can hold columns, but columns can't hold sections or other columns.",
  "slot-not-found": "That column is no longer there. Check the layout Component's settings, then try again.",
  "page-full": "This Page has as many Components as it can hold. Remove one before adding another.",
  "frame-has-no-settings": "The Site frame has no address or search settings: each Page keeps its own.",
  "content-type-unknown": "That kind of Content can't have a Detail layout.",
  "component-not-found": "That Component is no longer on the Page.",
  "settings-invalid": "A Component setting is not valid. Correct it and save again.",
  "bulk-nothing-chosen": "Tick at least one item first.",
  "bulk-too-many": `Choose up to ${MAX_BULK_ITEMS} items at a time.`,
  "bulk-tags-missing": "Type the tags to add or remove.",
  "bulk-action-unknown": "Choose what to do with the ticked items.",
  "nothing-to-publish": "There are no unpublished changes to publish.",
  "theme-invalid": "That value is not valid. Colours must be like #1a2b3c, and sizes within the range shown.",
  "theme-contrast":
    "That colour is too hard to read against its background. Text needs a contrast of at least 4.5 to 1 (WCAG AA).",
  "theme-version-not-found": "That Theme version does not exist.",
  "theme-version-unusable": "That Theme version uses something no longer available, such as a font, so it can't be restored.",
  "template-unknown": "That Base template is not available. Choose another, or start blank.",
  "billing-not-configured": "Billing isn't switched on yet. Nothing is charged until it is.",
  "billing-already-set-up": "Payment details are already set up. Use Manage payment details to change them.",
  "billing-not-set-up": "Add payment details first.",
  "billing-nothing-to-pay": "None of your Sites are billed at the moment, so there's nothing to pay yet.",
  "billing-custom": `With more than ${MAX_PRICED_SITES} Sites we agree a price with you. Get in touch and we'll set it up.`,
  "billing-interval-invalid": "Choose monthly or yearly billing.",
  "plan-invalid": "Choose Standard or Plus.",
  "saved-theme-name-missing": "Give the Saved theme a name of 80 characters or fewer.",
  "saved-theme-name-taken": "The Workspace already has a Saved theme with that name. Choose another name, or tick Replace to update it.",
  "saved-theme-not-found": "That Saved theme is no longer in this Workspace.",
  "saved-theme-unusable": "That Saved theme uses something no longer available, such as a font, so it can't be applied.",
  "saved-theme-not-yours": "Only whoever saved a Saved theme, or a Workspace owner, can replace or delete it.",
  "css-syntax": "That CSS could not be read: check for a missing brace, quote or comment end.",
  "css-html": "CSS can't contain the < character.",
  "css-script": "CSS can't contain javascript:, expression() or -moz-binding.",
  "css-import": "CSS can't use @import, @charset or @namespace. Add the rules here instead.",
  "css-url": "url() can point only at https addresses, data, or paths on the Site.",
  "css-too-long": "CSS must be 50,000 characters or fewer.",
  "media-missing": "Choose a file to upload.",
  "media-unsupported":
    "That kind of file can't be added. Use JPEG, PNG, WebP, GIF or AVIF images; MP4, WebM or MOV video; MP3, WAV, FLAC or M4A audio; or PDF or ZIP files.",
  "media-too-large": "That file is too large. Images can be up to 25 MB and 50 million pixels, video 250 MB, audio 100 MB and other files 50 MB.",
  "media-not-found": "That media is not in this Artist's library.",
  "tags-missing": "Add at least one tag. Photos and videos need one so they can be found.",
  "tag-too-long": "Tags must be 50 characters or fewer.",
  "tag-invalid": "Tags need at least one letter or number.",
  "tag-similar": "That tag is close to one you already have.",
  "tag-exists": "There's already a tag with that name. Merge into it instead.",
  "tag-in-use": "Only tags no media has can be deleted. Merge it into another tag instead.",
  "tag-action-unknown": "Choose whether to rename, merge or delete the tag.",
  "tag-merge-same": "Choose a different tag to merge into.",
  "tag-not-found": "That tag is not one of this Artist's.",
  "media-replace-kind": "Choose a file of the same kind: a photo for a photo, a video for a video.",
  "focal-point-invalid": "Choose a point on the photo.",
  "list-view-invalid": "Choose Grid or List.",
  "media-in-use": "Something still uses it. Open it to see what, and take it out there first.",
  "image-needs-alt": "An image here has no alt text. Add it in the media library (or mark the image decorative), then try again.",
  "alt-text-too-long": "Alt text must be 250 characters or fewer.",
  "alt-text-unhelpful": "Say what the image shows, not that it is an image or its file name.",
  "alt-text-missing": "Say what the photo shows, for people who can't see it.",
  "caption-too-long": "The caption must be 300 characters or fewer.",
  "credit-too-long": "The credit must be 120 characters or fewer.",
  "alt-text-in-use": "This image is used on a Page or in Content (such as a News post, gallery, the Artist profile or a Line-up member), so it needs alt text. Describe it, or mark it decorative.",
  "pattern-invalid":
    "A URL pattern needs {slug} once, and may use {year} and {month} (with the year; not for Songs, which have no date); other parts are lower-case letters, numbers and hyphens, such as news/{slug}.",
  "detail-layout-exists": "This Site already has that Detail layout.",
  "detail-tag-not-allowed": "Only News post layouts can be for one tag.",
  "detail-tag-invalid": "Write one tag, up to 40 characters, such as live reviews.",
  "news-not-found": "That News post is not in this Artist's news.",
  "slug-invalid": "A URL name can use only lower-case letters, numbers and hyphens, and must be 80 characters or fewer.",
  "slug-taken": "Another item of this kind for this Artist already uses that URL name.",
  "gig-not-found": "That Gig is not in this Artist's Gigs.",
  "gig-date-invalid": "Enter the Gig's date.",
  "gig-time-invalid": "Enter a time such as 20:00, or leave it empty.",
  "gig-venue-missing": "Enter the venue.",
  "gig-city-missing": "Enter the town or city.",
  "gig-country-missing": "Enter the country.",
  "gig-ticket-link-missing": "Add the ticket link, or change the status from On sale.",
  "news-body-missing": "Write the text of the post.",
  "news-cover-missing": "Choose a cover photo.",
  "release-artwork-missing": "Choose the artwork.",
  "release-tracks-missing": "Add at least one track.",
  "gallery-photos-missing": "Add at least one photo.",
  "gallery-videos-missing": "Add at least one video.",
  "member-role-missing": "Enter their role, such as Vocals or Guitar.",
  "member-photo-missing": "Choose a photo of them.",
  "media-needs-tag": "A photo or video here has no tags. Add one in the media library, then try again.",
  "gig-status-invalid": "Choose a ticket status from the list.",
  "gig-list-too-long": "Use one name per line: up to 20 support acts or 100 songs, each 200 characters or fewer.",
  "gallery-link-invalid": "A gallery link must be an https address or a path on the Site, such as /photos/belfast-1979.",
  "release-not-found": "That Release is not in this Artist's discography.",
  "release-date-invalid": "Enter the date it came out, or comes out.",
  "release-type-invalid": "Choose a release type from the list.",
  "release-track-invalid":
    "Give every track a title of up to 200 characters, a length such as 3:45 (or none) and lyrics of up to 20,000 characters. Up to 100 tracks.",
  "release-track-audio-invalid": "Choose each track's audio from this Artist's media library: an MP3, M4A, WAV or FLAC file.",
  "release-link-invalid": "Links must be https addresses.",
  "release-buy-links-invalid": "Put each buy link on its own line as Name | https://address, up to 10.",
  "release-personnel-invalid": "Put each person on their own line as Name | role, up to 100, each 200 characters or fewer.",
  "credits-too-long": "Credits must be 5,000 characters or fewer.",
  "gallery-not-found": "That Photo gallery is not in this Artist's galleries.",
  "gallery-date-invalid": "Enter the gallery's date.",
  "gallery-photo-invalid": "Captions must be 300 characters or fewer, and credits 200.",
  "gallery-too-many-photos": "A Photo gallery can hold up to 500 photos. Split it into more than one gallery.",
  "video-gallery-not-found": "That Video gallery is not in this Artist's galleries.",
  "song-not-found": "That Song is not in this Artist's songs.",
  "lyrics-too-long": "Lyrics must be 20,000 characters or fewer.",
  "video-link-invalid": "Put each video link on its own line: a YouTube or Vimeo address, such as https://www.youtube.com/watch?v=… or https://vimeo.com/….",
  "video-invalid": "Video titles must be 200 characters or fewer, and descriptions 2,000. Uploaded videos must be videos from this Artist's media library.",
  "video-captions-invalid": "Captions must be a WebVTT (.vtt) file from this Artist's media library, on an uploaded video.",
  "video-date-invalid": "Give each video's date as a real date, such as 10 December 1979, or leave it empty.",
  "gallery-order-invalid": "Order every gallery once: the list changed while you were ordering it, so try again.",
  "author-too-long": "The author's name must be 200 characters or fewer.",
  "video-needs-captions": "Uploaded videos need captions before the gallery can be published: upload a WebVTT (.vtt) file to the media library and choose it for the video.",
  "gallery-too-many-videos": "A Video gallery can hold up to 200 videos. Split it into more than one gallery.",
  "description-too-long": "Descriptions must be 2,000 characters or fewer.",
  "short-bio-too-long": "The short bio must be 500 characters or fewer.",
  "genre-too-long": "The genre must be 100 characters or fewer.",
  "profile-social-links-invalid": "Put each social link on its own line as an https address, up to 20.",
  "profile-supporter-links-invalid": "Put each supporter link on its own line as Name | https://address, up to 20.",
  "booking-invalid": "Check the booking contact: a name of up to 200 characters, an email address such as bookings@example.com, and a phone number of digits, spaces and + ( ) -.",
  "profile-too-many-images": "Choose up to 20 images.",
  "member-not-found": "That Line-up member is not in this Artist's line-up.",
  "member-invalid": "A bio must be 5,000 characters or fewer.",
  "lineup-full": "A line-up can hold up to 100 Line-up members.",
  "member-order-invalid": "The line-up changed while you were reordering it. Check the order and save again.",
  "press-quote-not-found": "That press quote is not in this Artist's press quotes.",
  "press-quote-invalid": "Enter the quote, up to 1,000 characters.",
  "press-link-invalid": "Enter the article's full web address, such as https://www.nme.com/reviews/the-undertones.",
  "press-date-invalid": "Enter a real date, or leave the date empty.",
  "fan-not-found": "That Fan is not in this Artist's fan club.",
  "enquiry-not-found": "That enquiry is not one of this Artist's.",
  "bandsintown-artist-missing": "Enter the Artist's name as it is on Bandsintown, or its Bandsintown artist ID.",
  "bandsintown-key-invalid": "Bandsintown didn't accept that API key. Copy it again from Bandsintown for Artists: Settings → General → API key.",
  "bandsintown-artist-not-found": "Bandsintown has no artist by that name for this API key. Check the spelling, or use the artist ID (such as id_12345).",
  "bandsintown-unavailable": "Bandsintown didn't answer just now. Try again in a few minutes.",
  "bandsintown-not-connected": "Connect Bandsintown first.",
  "bandsintown-nothing-pending": "There are no Bandsintown changes waiting for this Gig.",
  "import-audio-missing": "Name each track's audio file as it is in the media library (its file name or title), after the title and length: Teenage Kicks | 2:27 | teenage-kicks.mp3.",
  "import-image-missing": "No image with that file name or title is in the media library. Upload it first, or check the spelling.",
  "import-file-missing": "Choose a CSV or Excel (.xlsx) file to import.",
  "import-file-unreadable": "That file couldn't be read. Save it as CSV or Excel (.xlsx) and try again.",
  "import-file-empty": "That file has no rows to import below its header row.",
  "import-too-many-rows": "That file has more than 5,000 rows. Split it into smaller files.",
  "import-too-many-columns": "That file has more than 60 columns. Remove the ones not needed.",
  "import-file-too-large": "That file is larger than 10 MB. Split it into smaller files.",
  "import-type-invalid": "Choose what the file holds.",
  "import-not-found": "That import is not one of this Artist's, or it has expired. Upload the file again.",
  "import-already-run": "That import has already been run.",
  "import-match-required": "Choose a column for every required field.",
  "import-date-invalid": "Use a date such as 2026-12-10 or 10/12/2026 (day first), or leave it empty.",
  "fan-story-not-found": "That fan story is not one of this Artist's.",
  "presale-code-not-found": "That presale code is not in this Artist's presale codes.",
  "presale-code-invalid": "Give the presale code a title of up to 200 characters, a code of up to 100 and details of up to 1,000.",
  "presale-link-invalid": "Enter the ticket shop's full web address, such as https://tickets.example.com/presale.",
  "presale-title-missing": "Say what the presale code is for.",
  "presale-date-invalid": "Enter a real date for the last day.",
  "presale-date-missing": "Enter the last day Fans see it.",
  "summary-too-long": "Summaries must be 160 characters or fewer.",
  "body-too-long": "That text is too long to save.",
  "rich-text-link-invalid": "A link must go to a web address (https://…), an email address (mailto:…) or a page on this Site (/…). Write it as [the words](address).",
  "tags-invalid": "Use up to 10 tags, separated by commas, each 40 characters or fewer.",
  "go-live-invalid": "Enter a real date and time, such as 10/12/2026 09:30.",
  "theme-changed": "Someone saved a newer version of the Theme. Check it, then publish again.",
} as const;
export type WorkspaceErrorCode = keyof typeof WORKSPACE_ERROR_MESSAGES;

/** The message for a code from a query string, or null if it is not one of ours. */
export function workspaceErrorMessage(code: string | undefined) {
  return code && Object.hasOwn(WORKSPACE_ERROR_MESSAGES, code)
    ? WORKSPACE_ERROR_MESSAGES[code as WorkspaceErrorCode]
    : null;
}

/**
 * For admin screens: a refused request (wrong Workspace, no role, no such
 * thing) shows not-found, whatever the reason; anything else is a real error.
 */
export function notFoundOnRefusal(error: unknown): never {
  if (error instanceof WorkspaceError) notFound();
  throw error;
}

/** For something a screen can do without, such as the media browser for someone who can't use the media library: a refusal is nothing; anything else is a real error. */
export function nothingOnRefusal(error: unknown): undefined {
  if (error instanceof WorkspaceError) return undefined;
  throw error;
}
