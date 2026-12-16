# Logging and error tracking

The server writes one JSON object per line: `info` and `debug` to standard output, `warn` and `error` to standard error. Event names are stable. Tools and agents may rely on them, so rename an event only by adding the new name and listing the old one as retired below.

Code: `src/observability/log.ts` (logger, context, redaction), `src/observability/errors.ts` (unhandled errors), `instrumentation.ts` (Next.js hook and Sentry), `proxy.ts` (request ids).

## Every event has

| Field | Meaning |
|---|---|
| `time` | ISO 8601 timestamp |
| `level` | `debug`, `info`, `warn` or `error` |
| `event` | Stable event name, from the catalogue below. It is the message: events carry data fields, not prose. |
| `requestId` | The request's id. Taken from an incoming well-formed `x-request-id` header, otherwise generated; returned in the response's `x-request-id` header. Present on everything logged while handling a request. |
| `workspaceSlug`, `workspaceId`, `artistId`, `siteId`, `staffId`, `platformStaffId` | Who and what the request concerns, where known (`platformStaffId`: Platform staff in the Platform admin) |
| `error` | On errors: `{ name, message, stack, digest?, cause? }` |

## Never logged

Email addresses, sign-in or session tokens, cookies, passwords, links or form contents. Fields whose names match `token|password|secret|cookie|authorization|email|link` become `"[redacted]"`, and any email address inside a string becomes `[email]`. Query strings are dropped from logged paths, and so is the token in a private preview link (`/_preview/[redacted]`, and a design preview's `/_design/[redacted]`). Log ids, not people.

The development mailer (`src/email/dev-mailer.ts`) prints sign-in links to the terminal on purpose. It is not part of the structured log, and a real email service replaces it before deployment.

## Settings

- `LOG_LEVEL`: lowest level written (default `info`; `warn` under tests).
- `SLOW_QUERY_MS`: queries slower than this are logged as `db.query.slow` (default 200).
- `SENTRY_DSN`: when set, unhandled errors also go to Sentry, tagged like `request.failed`, with no user details, cookies, headers, bodies or query strings. Unset locally, so nothing leaves the machine. `SENTRY_ENVIRONMENT` names the environment (default `NODE_ENV`).

## Event catalogue

### Requests

| Event | Level | Fields | When |
|---|---|---|---|
| `site.page.served` | info | `path`, `pageNumber` (above 1 for `<address>/page/N`), `durationMs`, Site tags | A Site Page was rendered |
| `site.legal.served` | info | `document` (`privacy`, `cookies`, `accessibility`), `durationMs`, Site tags | A generated legal page was rendered (the Site has no Page of its own there) |
| `site.not_found_page.served` | info | `path` (always /not-found), `durationMs`, Site tags | The Site's own Page not found was rendered for an address with nothing there (logged after `site.page.not_found`) |
| `site.page.not_found` | info | `path`, `durationMs`, Site tags, and `reason: "page-number"` for a page number past every list's end | The Site exists but nothing is at the path: no Page, no page of a Page's lists, no live item under a Detail layout's URL pattern; or a page number past every list's end |
| `site.detail.served` | info | `path`, `contentType` (`news`, `gig`, `release`, `photo-gallery`, `video-gallery`, `song`), `itemId`, `durationMs`, Site tags | A Content item was shown through the Site's Detail layout |
| `site.preview.served` | info | `pageId`, `itemId` (a Content item's preview, else null), `durationMs`, Site tags | A private preview link showed a Page's Draft |
| `site.design_preview.served` | info | `directionId`, `durationMs`, Site tags | A Design direction's signed preview link showed it (`/_design/<token>`, a day long) |
| `site.design_drafts.served` | info | `designSessionId`, `durationMs`, Site tags | The Refine with AI screen's signed preview link showed a Page (home at `/_design/<token>`, others at `/_design/<token>/path/<address>`, for the Design check) and the frame as their Drafts hold them, a day long |
| `site.preview.refused` | info | `reason` (`unknown`, `expired`, `other-site`), `durationMs`, Site tags | A preview link (a Page's or a design's) showed nothing. `unknown` also covers links ended by publishing or discarding. |
| `site.old_address.redirected` | info | `path`, `to`, `durationMs`, Site tags | An old address was sent on permanently (308): a Content item's URL name from before it changed, or one of the Site's redirects |
| `site.media.not_found` | info | `siteId` (or null), `mediaId` | A Site was asked for media that isn't its Artist's, doesn't exist, or isn't served (such as an image's original) |
| `site.video_thumbnail.not_found` | info | `siteId` (or null), `videoId` | A Site was asked for a video poster that isn't a YouTube video in its Artist's published Video galleries |
| `site.video_thumbnail.none_on_youtube` | info | `siteId`, `videoId` | YouTube has no still for a video a Site shows (removed or private there); a blank poster is served |
| `site.video_thumbnail.fetch_failed` | warn | `siteId`, `videoId`, error | Fetching a video's still from YouTube failed or timed out (5s); a blank poster is served, cached 5 minutes |
| `site.social_feed.not_found` | info | `siteId` (or null) | A Site was asked for a Social feed image that isn't one of its Artist's copied Instagram posts |
| `component.load_failed` | error | `type`, `position`, error | A Component's data (such as a news list) could not be loaded; it was left off and the rest of the Page shown |
| `component.render_skipped` | warn | `type`, `position`, `reason` (`type-unknown`, `settings-invalid`), and for invalid settings `setting` and `problem` (the schema's issue code) | A Component on a Page or preview was left out because it is not in the library or its saved settings no longer fit its schema |
| `theme.custom_css_skipped` | warn (error if the check itself threw) | `reason` (as `theme.custom_css_refused`, or `check-failed`), `line`, Site tags | Saved custom CSS failed its check when the Site was served, so the Site was served without it. Logged once per distinct CSS per server. |
| `site.unknown_host` | info | `host`, `path`, `durationMs` | No Site answers at the host |
| `admin.form.handled` | info | `method`, `path`, `status`, `durationMs` | A Staff form was handled (any outcome; `status` 500 when it threw) |
| `admin.form.refused` | info | `code`, `field` (the first problem, and its field when known), `problemCount` | A form was refused with a `WorkspaceError` code (see `src/admin/workspace-error.ts`); a form checked as a whole reports every problem at once |
| `admin.sign_in.send`, `admin.sign_in.confirm`, `admin.sign_out` | info | `method`, `path`, `status`, `durationMs` | Sign-in and sign-out requests |
| `admin.download` | info | `method`, `path`, `status`, `durationMs` | A Staff download, such as a Fan list, one Fan's data or a full Artist export (logged when the download starts; a streamed export logs `artist.exported` when it finishes) |
| `admin.json.handled` | info | `method`, `path`, `status`, `durationMs` | A Staff request sent by script and answered in JSON, such as one file of a drag-and-drop upload (`status` 422 when refused) |
| `admin.theme_chosen` | info | `method`, `path`, `status`, `durationMs` | A browser chose the admin's Light, Dark or System theme |
| `platform.sign_in.send`, `platform.sign_in.confirm`, `platform.sign_out` | info | `method`, `path`, `status`, `durationMs` | Platform admin sign-in and sign-out requests |
| `platform.second_step.handled`, `platform.passkey.options` | info | `method`, `path`, `status`, `durationMs` | A Platform admin second-step answer (code or passkey), or a request for passkey options |
| `platform.form.refused` | info | `code`, `field` | A Platform admin form was refused with a `PlatformError` code (`src/platform/platform-error.ts`) |
| `platform.form.handled` | info | `method`, `path`, `status`, `durationMs` | A Platform admin form was handled (any outcome) |
| `platform.theme_chosen` | info | `method`, `path`, `status`, `durationMs` | A browser chose the Platform admin's theme |
| `job.bandsintown_sync` | info | `method`, `path`, `status`, `durationMs` | The scheduler called the Bandsintown sync (404 without the right `CRON_SECRET`) |
| `job.social_posts` | info | `method`, `path`, `status`, `durationMs` | The scheduler called the scheduled Social posts job (404 without the right `CRON_SECRET`) |
| `job.social_feed` | info | `method`, `path`, `status`, `durationMs` | The scheduler called the Social feed refresh job (404 without the right `CRON_SECRET`) |
| `social.meta_callback` | info | `method`, `path`, `status`, `durationMs` | Facebook sent Staff back from connecting; passed on to their Workspace's address (404 for a connection we don't know) |
| `social.meta_return` | info | `method`, `path`, `status`, `durationMs` | Staff arrived back at their Workspace from Facebook; the Pages they manage are collected |
| `social.tiktok_callback` | info | `method`, `path`, `status`, `durationMs` | TikTok sent Staff back from connecting; passed on to their Workspace's address (404 for a connection we don't know) |
| `social.tiktok_return` | info | `method`, `path`, `status`, `durationMs` | Staff arrived back at their Workspace from TikTok; the account they signed in with is connected |
| `job.billing_sync` | info | `method`, `path`, `status`, `durationMs` | The scheduler called the daily billing run (404 without the right `CRON_SECRET`) |
| `job.analytics_sweep` | info | `method`, `path`, `status`, `durationMs` | The scheduler called the daily Site analytics sweep, which deletes yesterday's salt and visitor hashes (404 without the right `CRON_SECRET`) |
| `billing.webhook` | info | `method`, `path`, `status`, `durationMs` | Stripe called the webhook (404 when Stripe isn't set up, 400 for a bad signature) |
| `site.mailing_list` | info | `method`, `path`, `status`, `durationMs` | A visitor posted the Mailing list sign-up form |
| `site.enquiry` | info | `method`, `path`, `status`, `durationMs` | A visitor posted an Enquiry form |
| `site.count` | info | `method`, `path`, `status`, `durationMs` | A browser reported a ticket or Listen click (`ping`) for Site analytics; always 204 |
| `site.consent` | info | `method`, `path`, `status`, `durationMs` | A visitor's cookie choice was posted (banner, player or cookie page) |
| `site.fan.sign_in`, `site.fan.confirm`, `site.fan.sign_out`, `site.fan.invite`, `site.fan.story` | info | `method`, `path`, `status`, `durationMs` | A Fan club form on a Site: asking for a sign-in link, using it, signing out, inviting a friend, sending a Fan story |
| `site.fan_story_photo.not_found` | info | `siteId` (or null), `photoId` | A Site was asked for a Fan story photo that isn't its Artist's, isn't approved, or doesn't exist |
| `request.failed` | error | `method`, `path`, `host`, `routePath`, `routeType`, `error`, plus the Workspace, Artist, Site and Staff the request had reached | Any error no handler caught. In the Edge runtime (none used today) only `error.name` is logged. |
| `error_tracker.failed` | warn | `error` | Sentry itself threw while reporting |
| `db.query.slow` | warn | `durationMs`, `sql` (text only, never parameters, first 500 characters) | A query took longer than `SLOW_QUERY_MS` |

### Domain events

| Event | Fields |
|---|---|
| `auth.sign_in_link.requested` | `workspaceSlug`, `matched` (whether the address had an account) |
| `auth.signed_in` | `workspaceSlug`, `staffId` |
| `auth.sign_in.failed` | `workspaceSlug`, `reason` (`unknown-link`, `link-used-or-expired`) |
| `auth.signed_out` | `staffId` |
| `platform.sign_in_link.requested` | `matched` (whether the address is Platform staff) |
| `platform.sign_in_link.limited` (warn) | `platformStaffId`: the address has had 5 links this hour, so none was sent |
| `platform.sign_in.link_used`, `platform.sign_in.failed` | `platformStaffId`, or `reason` (`link-used-or-expired`) |
| `platform.second_step.set_up` | `platformStaffId`, `method` (`authenticator`, `passkey`) |
| `platform.second_step.wrong_code` (warn) | `platformStaffId`, `failedCodes` |
| `platform.second_step.passkey_refused` (warn) | `platformStaffId` |
| `platform.signed_in` | `platformStaffId`, `method` |
| `platform.signed_out` | `platformStaffId` |
| `platform.workspace.created` | `workspaceId`: a Platform owner created a Workspace and invited its owner |
| `platform.workspace.owner_invited`, `platform.workspace.invitation_resent`, `platform.workspace.invitation_cancelled` | `workspaceId`, and `staffId` for the last two |
| `platform.site.billing_changed` | `workspaceId`, `siteId`, `plan`, `previous`, `freeUntil`: a Platform owner set a Site's Plan or free period |
| `platform.workspace.free_builds_given` | `workspaceId`, `count`, `left`: a Platform owner gave free AI builds |
| `platform.workspace.suspended`, `platform.workspace.lifted` | `workspaceId`: a Platform owner suspended a Workspace by hand, or lifted its suspension |
| `help.replied` | `helpRequestId`, `closed`, `emailed`: Platform staff answered a help request (#276) |
| `help.status_changed` | `helpRequestId`, `status`, `platformStaffId`: a help request was closed or opened again without a reply |
| `help.customer_replied` | `helpRequestId`: the customer answered, by email or under Get help; `help.notify_failed` when support couldn't be emailed about it |
| `help.inbound`, `help.inbound_received` | the inbound-email webhook's request, and `result` (`attached`, `unknown`, `sender-unknown`, `empty`); `help.inbound_refused` (warn) when the sender isn't the request's Staff member or an owner |
| `platform.ai.budget_set`, `platform.ai.paused`, `platform.ai.resumed` | `budgetUsd`, or `workspaceId` (null for everyone): a Platform owner set the AI budget or paused the AI site creator (#277) |
| `ai.budget_reached` (warn) | `percent` (80 or 100), `month`: the month's AI spend passed that much of the budget, and Platform owners were emailed; `ai.budget_email_failed` (error) when one couldn't be |
| `ai.spend_record_failed` (error) | `designSessionId`: a model call's cost couldn't be kept for AI spend (the call itself went on) |
| `business.mrr_snapshot` | `month`, `mrrPence`: the daily billing run kept the month's MRR for the business numbers (#278); `business.mrr_snapshot_failed` (error) when it couldn't |
| `platform.view_as.started` | `workspaceId`, `emergency`: Platform staff started a View as (ADR 0013) |
| `support.access_given`, `support.access_withdrawn` | `workspaceId`, and `expiresAt` when given: a Workspace owner gave or withdrew Support access |
| `admin.view_as.handover`, `admin.view_as.exit` | `method`, `path`, `status`, `durationMs`: the admin took a View as hand-over link, or Platform staff exited View as |
| `platform.download` | `method`, `path`, `status`, `durationMs`: a Platform owner downloaded a Closed Workspace's Artist export |
| `platform.log.recorded` | `kind`, `workspaceId` (or null): an entry was added to the Platform log |
| `platform.staff.added`, `platform.staff.role_changed`, `platform.staff.removed`, `platform.staff.second_step_reset` | `platformStaffId` (the person changed), `role` where set; the acting Platform owner is in the request's context |
| `artist.created`, `artist.renamed`, `artist.removed` | `workspaceId`, `artistId` |
| `artist.exported` | `artistId`, `staffId`, `mediaFiles`, `missingFiles` (media rows whose file was not in storage; listed in the archive's missing-files.json), `durationMs`. Logged once the whole archive has been sent. |
| `artist.export.stopped` | `artistId`, `staffId`, `mediaFiles`, `filesWritten`, `durationMs`: the download was closed part way (cancelled by the browser), so the export stopped. Not a fault. |
| `artist.export.file_missing` (warn) | `artistId`, `mediaId`: a media file listed for the Artist was not in storage, so the export left it out. |
| `artist.export.failed` (error) | `artistId`, `staffId`, `mediaFiles`, `filesWritten`, `mediaId` (the file being read, or null), `durationMs`, `error`: the archive stopped part way; the download ends early and is not a valid .zip. |
| `artist.contributor_settings_changed` | `workspaceId`, `artistId`, `enabled` (Artist contributors allowed), `approval` (their Drafts need Approval) |
| `site.created` | `workspaceId`, `artistId`, `siteId`, `subdomain`, `siteWireframe` (the Site wireframe it was built from, or null for a blank Site) |
| `artist.main_site_set` | `workspaceId`, `artistId`, `siteId`, `staffId`: an owner or Designer made a Site its Artist's Main Site |
| `staff.invited` | `workspaceId`, `staffId`, `roles` (Artist id → role) |
| `staff.roles_changed` | `workspaceId`, `staffId`, `roles` (Artist id → role, or null when taken away) |
| `staff.removed` | `workspaceId`, `staffId` |
| `page.created` | `artistId`, `siteId`, `pageId`, and `path`, or `detailOf` (a Content type: `news`, `gig`, `release`, `photo-gallery`, `video-gallery`, `song`) for a Detail layout (with `detailTag` for a News post layout of one tag), or `frame: true` for the Site frame |
| `page.draft_saved` | `artistId`, `siteId`, `pageId`, `change` (`settings`, `component_added`, `component_changed`, `component_moved`, `component_removed`); for Component changes also `componentId` and `type`, `direction` (`up`, `down`) or `position` (the place dragged to, from 0) for moves, `parentId` and `slot` when added inside a layout Component, and `removedInside` (how many went with it) when a layout Component is removed |
| `page.published` | `artistId`, `siteId`, `pageId`, `path`, `components` (how many) |
| `page.link_in_bio.created` | `artistId`, `siteId`, `pageId`: a Site put on Plus was given its Link-in-bio page at /links |
| `page.takeover.booked` | `artistId`, `siteId`, `pageId`, `startsAt`, `endsAt`: a Page booked (or rebooked) as a Home takeover |
| `page.takeover.cancelled` | `artistId`, `siteId`, `pageId`: a Designer cancelled a Page's Home takeover booking |
| `page.takeover.cancelled_on_standard` | `siteId`, `pages` (how many): moving the Site back to Standard cancelled its bookings |
| `page.draft_discarded` | `artistId`, `siteId`, `pageId` |
| `page.drafts_built` | `artistId`, `siteId`, `changed`, `made`, `skipped`: many Pages given Drafts at once (Design with AI builds a direction) |
| `page.preview_link_created` | `artistId`, `siteId`, `pageId` |
| `content.preview_link_created` | `artistId`, `siteId`, `contentType`, `itemId` (Preview on a Content item: a link to its Draft through the Site's Detail layout) |
| `media.uploaded` | `artistId`, `mediaId`, `kind`, `size` (bytes), `variants` (how many resized copies) |
| `media.updated`, `media.deleted` | `artistId`, `mediaId` |
| `media_tag.renamed`, `media_tag.deleted` | `artistId`, `tagId` |
| `media_tag.merged` | `artistId`, `tagId` (the tag merged away), `intoTagId` |
| `media.replaced` | `artistId`, `mediaId`, `size` |
| `media.audio_copy.made` | `artistId`, `mediaId`, `size`, `copySize` (bytes), `durationMs`: the MP3 copy of a WAV or FLAC upload |
| `media.audio_copy.failed` | `artistId`, `mediaId`, `error`: no MP3 copy could be made, so Sites play the original (warn) |
| `media.bulk_tagged` | `artistId`, `action` (`add-tags`, `remove-tags`), `done`, `refused` (counts). Each item also logs `media.updated`. |
| `media.tags_suggested` | `artistId`, `suggested`, `looked` (counts): the tagging job (`npm run media:suggest-tags`) |
| `media.describe_skipped` | `mediaId`, `stopReason`: Claude gave no suggestion for a photo (declined) |
| `media.describe_failed` | `mediaId`, `status`: a request to look at a photo failed; the next run tries it again (warn) |
| `media.tag_suggestions_applied` | `artistId`, `count` |
| `media.bulk_deleted` | `artistId`, `done`, `refused` (counts). Each deleted item also logs its own `media.deleted`. |
| `news.created`, `news.draft_saved`, `news.unpublished`, `news.draft_discarded`, `news.deleted` | `artistId`, `newsPostId`; `madeByAi: true` on `news.created` for a post the AI site creator started (#214) |
| `news.published` | `artistId`, `newsPostId`, `scheduled` (whether its time is still to come) |
| `gig.created`, `gig.draft_saved`, `gig.published`, `gig.unpublished`, `gig.draft_discarded`, `gig.deleted` | `artistId`, `gigId` |
| `release.created`, `release.draft_saved`, `release.published`, `release.unpublished`, `release.draft_discarded`, `release.deleted` | `artistId`, `releaseId` |
| `gallery.created`, `gallery.draft_saved`, `gallery.published`, `gallery.unpublished`, `gallery.draft_discarded`, `gallery.deleted` | `artistId`, `galleryId` (a Photo gallery) |
| `song.created`, `song.draft_saved`, `song.published`, `song.unpublished`, `song.draft_discarded`, `song.deleted` | `artistId`, `songId` |
| `videoGallery.created`, `videoGallery.draft_saved`, `videoGallery.published`, `videoGallery.unpublished`, `videoGallery.draft_discarded`, `videoGallery.deleted` | `artistId`, `videoGalleryId` |
| `gallery_order.saved` | `artistId`, `contentType` (`photo-gallery` or `video-gallery`), `count` (galleries placed; the hand-set order, live at once) |
| `profile.saved` | `artistId` (the Artist profile, live at once), `fields` when only its text was saved (accepting the AI site creator's proposal) |
| `lineup.member_added`, `lineup.member_updated`, `lineup.member_deleted` | `artistId`, `memberId` (a Line-up member) |
| `lineup.reordered` | `artistId` |
| `press.quote_added`, `press.quote_updated`, `press.quote_deleted` | `artistId`, `quoteId` (a press quote) |
| `approval.submitted`, `approval.approved`, `approval.sent_back` | `artistId`, `contentType` (`news`, `gig`, `release`, `photo-gallery`, `video-gallery`, `song`), `itemId`, `staffId` (who submitted or decided). The note sent back is never logged. |
| `mailing_list.connected` | `artistId`, `provider` (`mailchimp`, `kit`), `staffId`, `lists` (how many the account has). Never the API key. |
| `mailing_list.list_chosen` | `artistId`, `provider`, `staffId`, `listId` |
| `mailing_list.disconnected` | `artistId`, `provider`, `staffId` |
| `mailing_list.lists_failed` (warn) | `artistId`, `provider`, `reason` (`key-invalid`, `unavailable`), `status` (the service's HTTP status, or null when it didn't answer), `detail` (its error title) |
| `mailing_list.key_unreadable` (error) | `artistId`, `provider`: the stored API key can't be decrypted (saved under another `SECRETS_KEY`); Staff must connect again |
| `mailing_list.signed_up` | `artistId`, `siteId`, `provider`. Never the visitor's address. |
| `mailing_list.signup_failed` (info when the service refused the address, it had unsubscribed before, or it hit the limit; warn when it or the connection failed, error when the key can't be decrypted) | `artistId`, `siteId`, `provider`, `reason` (`refused`, `unsubscribed`, `limited` (one address, three an hour), `unavailable`, `not-connected`, `key-unreadable`), `status`, `detail` (the service's error title, or the network error's name). Never the address. |
| `mailing_list.signup_ignored` | `siteId`, `artistId`, `reason` (`honeypot`: a bot filled the hidden box) |
| `enquiry.received` | `siteId`, `artistId`, `componentId` (the Enquiry form), `enquiryId`, `delivery` (`sent`, or `failed` when the email couldn't be sent: the enquiry is still kept), `answers` (how many). Never what the visitor wrote, their address or IP address. |
| `enquiry.email_failed` (error) | `siteId`, `artistId`, `componentId`, `enquiryId`, with the mailer's error |
| `enquiry.ignored` | `siteId`, `artistId`, `componentId`, `reason`: spam turned away while telling the sender it went (`honeypot`: the hidden box was filled; `token`: no valid signed time the form was shown, or one for another form; `too-fast`: sent within 3 seconds of the form being shown) |
| `enquiry.refused` | `siteId`, `artistId`, `componentId`, `reason` (`form-expired`: open over a day; `form-changed`: the form is no longer live or has no address; `questions-changed`: the Designer changed its questions since it was shown; `limited`: one sender, five sendable enquiries per Site in ten minutes; `invalid`, with `problems`: which questions were missing or wrong, as `index:problem`, never the answers) |
| `enquiry.deleted` | `artistId`, `enquiryId`, `staffId` |
| `import.uploaded` | `artistId`, `importId`, `contentType`, `rows`, `columns`. Never the file's contents. |
| `import.refused` | `artistId`, `contentType`, `reason` (`unreadable`, `empty`, `too-many-rows`, `too-many-columns`) |
| `import.row_failed` (error) | `artistId`, `importId`, `row`: an unexpected error on one row (refusals by the Content type's checks are listed on the import's screen instead) |
| `content.bulk_finished` | `artistId`, `contentType`, `action` (`publish`, `unpublish`, `delete`), `done`, `refused` (counts). Each item also logs its own single action's event. |
| `import.finished` | `artistId`, `importId`, `contentType`, `rows`, `created`, `published`, `keptAsDraft`, `failed`, `durationMs`. Each item also logs its own `<type>.created` / `<type>.published`. |
| `undertones.item_failed` (warn) | `artistId`, `kind`, `sourceId` (the old site's id), `reason`: one item the Undertones migration (`npm run migrate:undertones`) could not add |
| `undertones.migrated` | `artistId`, `added`, `alreadyThere` (counts per kind), `addressesFilledIn` (News posts already there whose links' addresses were filled in), `filledIn` (authors, descriptions, video dates and galleries placed in order on items already there), `failed`. Migrated items are written straight in and log no `<type>.created` of their own. |
| `bandsintown.connected` | `artistId`, `staffId`, `publishNew` (new Gigs go live rather than staying Drafts). Never the API key. |
| `bandsintown.connect_failed` (warn) | `artistId`, `reason` (`bandsintown-key-invalid`, `bandsintown-artist-not-found`, `bandsintown-unavailable`), `status` (Bandsintown's HTTP status, or null when it didn't answer) |
| `bandsintown.disconnected` | `artistId`, `staffId` |
| `bandsintown.synced` | `artistId`, `events` (upcoming events Bandsintown listed), `added`, `updated`, `held` (Gigs edited by hand whose Bandsintown changes now wait for Staff), `durationMs` |
| `bandsintown.sync_failed` (warn) | `artistId`, `reason` (as `connect_failed`; `bandsintown-key-invalid` with a null `status` means the stored key could not be decrypted, saved under another `SECRETS_KEY`), `status`. Shown on the Artist's Bandsintown screen too. |
| `bandsintown.sync_crashed` (error) | `artistId`, with the error: an unexpected error syncing one Artist in the scheduled run; the others still run |
| `bandsintown.sync_all` | `artists` (connected), `failed`: one scheduled run finished |
| `bandsintown.changes_decided` | `artistId`, `gigId`, `decision` (`take`: Bandsintown's changes merged into the Gig's Draft; `keep`: Staff's version kept), `staffId` |
| `billing.checkout_started` | `workspaceId`, `interval`, `quantity` (billed Sites): an owner went to Stripe Checkout |
| `billing.subscribed` | `workspaceId`: Checkout finished and the subscription is linked |
| `billing.status_changed` | `workspaceId`, `status` (Stripe's subscription status) |
| `billing.event_unmatched` (warn) | `event` (`checkout-completed`, `subscription-changed`, `payment-completed`), `status`: a Stripe event for a Workspace or subscription we don't have |
| `billing.second_subscription` (warn) | `workspaceId`: a second Checkout finished while a subscription was still running; the new one is linked and the old one needs cancelling in Stripe |
| `billing.webhook_refused` (warn) | `reason` (the error's name): a webhook call whose signature didn't check out |
| `billing.interval_chosen` | `workspaceId`, `interval` (`month`, `year`) |
| `billing.synced` | `workspaceId`, `interval`, `quantity`, `plusQuantity`, `proQuantity`, `previous`, `previousPlus`, `previousPro`: Stripe's quantities changed to the billed Sites and their Plans' add-ons |
| `billing.custom_needed` (warn) | `workspaceId`, `sites`: over 150 billed Sites, so the bill was left for us to agree by hand |
| `billing.sync_failed` (error) | `workspaceId`, with the error: Stripe couldn't be updated (the Site change itself still happened; the daily run retries) |
| `billing.payment_failed` | `workspaceId`: Stripe's status turned to `past_due`; the owners were emailed |
| `billing.workspace_suspended`, `billing.workspace_lifted` | `workspaceId`: a Workspace became Suspended for non-payment, or that was lifted because nothing is owed now (#273) |
| `billing.standing_checked` | `workspaces`, `suspended`, `lifted`: the daily run checked Workspaces that might owe |
| `billing.standing_email_failed` (error) | `workspaceId`, `standing`, with the error: an owner wasn't emailed about their Workspace's standing |
| `billing.event_stale` | `status`: a Stripe subscription event older than the status we have arrived late, and was ignored |
| `billing.standing_failed` (error) | `workspaceId`, with the error: checking whether a suspension lifts after a billing change failed (the change itself still happened; the daily run checks again) |
| `billing.workspace_closed` | `workspaceId`, `by` (`owner`, `platform`, `non-payment`): a Workspace was closed (#274) |
| `billing.workspace_reopened` | `workspaceId`: a Platform owner reopened a Closed Workspace |
| `billing.workspace_deleted` | `workspaceId`, `folders`: everything in a Workspace closed 90 days ago was deleted, then its stored files |
| `billing.closing_checked` | `warned`, `closed`, `deleted`, `failed`: the daily run's closing part |
| `billing.closing_failed` (error) | `workspaceId`, with the error: warning, closing or deleting one Workspace failed; the rest carried on |
| `billing.end_subscription_failed` (error) | `workspaceId`, `when` (`period-end`, `now`, `carry-on`), with the error: Stripe couldn't be told; for a Closed Workspace the daily run asks again |
| `billing.sync_all` | `workspaces`, `failed`: one daily run finished |
| `billing.purchase_paid` | `purchaseId`, `siteId`, `kind` (`creator` or `steps`): Stripe said a one-off payment was made; the AI site creator's 30 days start (#215), or a step pack's 25 steps are added for 12 months (#217) |
| `social.connect_started` | `artistId`, `provider` (`meta`, `tiktok`): Staff pressed Connect on the Social accounts screen |
| `social.connect_failed` (warn) | `artistId`, `provider`, `reason` (`auth`, `unavailable`, `refused`), `detail` (the network's message). Never a token. |
| `social.pages_received` | `artistId`, `pages`: how many Facebook Pages the person manages |
| `social.connected` | `artistId`, `networks` (`facebook`, `instagram`, or `tiktok`) |
| `social.disconnected` | `artistId`, `networks` |
| `social.needs_reconnect` (warn) | `artistId`, `network`: the network refused the stored token, so Staff must connect again |
| `social.token_refreshed` | `artistId`, `network` (`tiktok`): a TikTok token that had run out (they last a day) was refreshed before use |
| `social.tiktok_creator_failed` (warn) | `artistId`, `reason`, `detail` (TikTok's words): TikTok's creator info couldn't be read for the post panel, so TikTok isn't offered there |
| `social.defaults_set` | `artistId`, `networks`: the Artist's default networks for a new Social post |
| `social.scheduled` | `artistId`, `postId`, `contentType`, `sendAt`, `networks` |
| `social.posted` | `artistId`, `postId`, `contentType`, `sent`, `failed` (networks) |
| `social.post_failed` (warn) | `artistId`, `postId`, `network`, `reason`, `detail` (the network's own words, also shown in the social log) |
| `social.post_cancelled` | `artistId`, `postId`, `reason`: a scheduled post whose item was unpublished, or whose Artist's Main Site left Plus, before it went |
| `social.schedule_changed`, `social.cancelled` | `artistId`, `postId` (and `sendAt` when changed) |
| `social.waits_for_item` | `artistId`, `postId`, `sendAt`: a scheduled post's item now goes live later, so the post waits for it |
| `social.post_crashed`, `social.delivery_crashed` (error) | `artistId`/`postId`, `network`, with the error: something unexpected went wrong sending; that network (or post) is marked failed and the run carries on |
| `social.requested` | `artistId`, `contentType`, `itemId`, `networks`: an Artist contributor set up a Social post with a Draft submitted for Approval |
| `social.request_sent` | `artistId`, `contentType`, `itemId`, `postId`: the item was approved, so its Social post was sent or scheduled |
| `social.request_refused` | `artistId`, `contentType`, `itemId`, `code`: the item was approved, but its Social post could not go (social posting no longer available, networks gone) |
| `social.request_failed` (error) | `artistId`, `contentType`, `itemId`, with the error: the item was approved but its Social post crashed |
| `social.due_sent` | `posts`, `sent`, `failed`: one run of the scheduled posts job |
| `social.post_on_publish_failed` (error) | `artistId`, `contentType`, `itemId`, `networks`, with the error: posting after Save and publish crashed; the item was still published |
| `social.feed_refreshed` | `artistId`, `posts` (read from Instagram), `added`, `removed`: one Artist's Social feed copy brought up to date |
| `social.feed_post_skipped` | `artistId`, `externalId`, `reason` (`no-image`): an Instagram post with no image to copy (a video without a cover) |
| `social.feed_image_failed` (warn) | `artistId`, `externalId`, with the error: one Instagram image couldn't be fetched or read; the next run tries again |
| `social.feed_refresh_failed` (warn) | `artistId`, with the error: one Artist's refresh failed (a refused token also logs `social.needs_reconnect`) |
| `social.feed_refresh_all` | `artists`, `failed`: one run of the Social feed job |
| `secrets.dev_key` (warn) | `SECRETS_KEY` is not set, so local development's fixed key encrypts stored API keys |
| `site.consent.chosen` | `siteId`, `artistId`, `choice` (`all` or `essential`). Never anything about the visitor. |
| `analytics.count_failed` (error) | `siteId`, and `action` for an action (#190), with the error: a page view or action could not be counted (the page was already served, the action already done). Never the visitor's IP address or browser. |
| `site.legal_saved` | `artistId`, `siteId`, `staffId`: a Site's legal settings (who runs it, contact) were saved |
| `site.redirects_saved` | `artistId`, `siteId`, `staffId`, `count`: a Designer saved a Site's redirects |
| `theme.saved` | `artistId`, `siteId`, `version`, `change` (`tokens`, `custom_css`, `restored`, `saved_theme`), and `restoredFrom` for a restore or `savedThemeId` for a Saved theme copied in |
| `saved_theme.saved` | `artistId`, `siteId` (the Site it was saved from), `savedThemeId`, `replaced` (an existing Saved theme of that name was updated), `staffId` |
| `saved_theme.deleted` | `artistId`, `siteId` (the Site whose screen it was deleted from), `savedThemeId`, `staffId` |
| `theme.custom_css_refused` | `artistId`, `siteId`, `reason` (`syntax`, `html`, `script`, `import`, `url`, `too-long`), `line` (or null) |
| `theme.published` | `artistId`, `siteId`, `version` |
| `undertones.site_built` | `artistId`, `siteId`, `changed` (how many of the images, profile logo, Theme and Site frame the run changed; 0 when already built) |
| `fan.sign_in_link.requested` | `artistId`, `siteId`, `existing` (already a Fan), `optIn`. Never the email address or the link. |
| `fan.joined`, `fan.signed_in` | `artistId`, `siteId`, `fanId` |
| `fan.sign_in_link.throttled` | `artistId`, `siteId`: an address already had three working links, so no email was sent |
| `fan.sign_in_link.artist_missing` (warn) | `artistId`, `siteId`: the Site's Artist wasn't found |
| `fan.sign_in.failed` | `artistId`, `siteId`, `reason` (`link-unknown-used-or-expired`) |
| `fan.signed_out` | `fanId` |
| `fan.invite.sent` | `artistId`, `siteId`, `fanId` (who invited). Never the friend's address. |
| `fan.invite.refused` | `artistId`, `siteId`, `fanId`, `reason` (`invalid`, `limit`, `recently-invited`: the address was invited in the last week, so no second email went) |
| `fan.invite.artist_missing` (warn) | `artistId`, `siteId`, `fanId`: the Site's Artist wasn't found |
| `fan.data_request` | `artistId`, `staffId`, `kind` (`list-export`, `fan-export`, `fan-deletion`), `memberNumber` (one Fan's requests; never their email), `fanCount` (list exports), `photos` (deletions: how many photo files are being removed). Written once the request is committed. Also kept in the `fan_data_requests` table as the UK GDPR record. |
| `fan.deletion.files_left` (error) | `artistId`, `memberNumber`, `photoId`, `error`: a deleted Fan's photo files could not be removed from storage; remove the folder `<artistId>/<photoId>/` by hand. |
| `fan.story.submitted` | `artistId`, `siteId`, `fanId`, `storyId`, `photos` (how many). Never the story's text or the Fan's name. |
| `fan.story.refused` | `artistId`, `siteId`, `fanId` (null when signed out), `problem` (`author-name`, `title`, `body`, `gig`, `photo`, `photo-alt`, `too-many-photos`, `limit`, `signed-out`), `photo` (which photo, 1 to 4, or null) |
| `fan.story.approved`, `fan.story.declined`, `fan.story.deleted` | `artistId`, `storyId`, `staffId` (who decided); for approved and declined, `from` (the status before: `declined` from `approved` is a take-down) |
| `presale.code_added`, `presale.code_updated`, `presale.code_deleted` | `artistId`, `presaleCodeId`. Never the code itself. |

### AI site creator

| Event | Fields |
|---|---|
| `design.session_started` | `designSessionId`, `artistId`, `siteId`, `model`, `images` (brief images added), `imagesForSite` (of those, ticked "use on the Site" and copied to the media library), `referenceSites` (websites the Designer likes, by address): a Designer sent a Design brief to the AI site creator |
| `design.reference_capture_failed` | `designSessionId`, `reason` (`not-public`, `unreachable`, `timed-out`, `too-big`, `no-browser`): Band CMS couldn't screenshot a reference site, so the Designer is asked for screenshots |
| `design.reference_answered` | `designSessionId`, `answer` (`uploaded`, `left-out`), `waiting` (reference sites still waiting): the Designer answered for a site that couldn't be screenshotted; at 0 the brief goes to the model |
| `design.capture_browser_missing` | `errorName` when launching failed: the server browser for screenshotting reference sites isn't installed here (error; set `CAPTURE_BROWSER_PATH` or install Chromium) |
| `design.model_called` | `designSessionId`, `model` (the one that answered), `outcome` (`answered`, `refused`, `failed`), `usedInput`, `usedOutput`, `usedCacheRead`, `usedCacheWrite` (token counts), `costEstimateUsd` (null for a model not in the price list), `durationMs`: one call to the creator's model (ADR 0010) |
| `design.answer_refused` | `designSessionId`, `problem`: the model's directions or mix failed the checks and are sent back once |
| `design.directions_offered` | `designSessionId`, `count`, `templates` (Base template ids, comma-separated) |
| `design.directions_failed` | `designSessionId`, `failure` (`refused`, `failed`): no usable directions came back (warn) |
| `design.direction_mixed` | `designSessionId`, `number` (the new direction), `templateId` |
| `design.mix_failed` | `designSessionId`, `failure` (`refused`, `failed`), `errorName` when the call threw: no usable mix came back (warn) |
| `design.direction_built` | `designSessionId`, `number`, `templateId`, `themeVersion` (unpublished), `changed`, `made`, `skipped` (Pages given Drafts, Pages added, paths skipped). Not logged when the build stopped to ask before replacing unpublished changes |
| `design.step_started` | `designSessionId`, `number`, `pictures` (how many sent), `aimed` (aimed at one part of a Page): a Designer sent a suggestion to refine a built Site |
| `design.step_taken` | `designSessionId`, `number`, `pages` (Drafts changed), `cssChanged`, `check` (`passed`, `failed`, `unchecked`, or `not-run`), `newsDrafts` (News posts started as Drafts), `profileProposed`: the step is in the Drafts and a new unpublished Theme version, checked and fixed |
| `design.profile_answered` | `designSessionId`, `number` (the step), `answer` (`accepted`: saved to the live profile; `declined`): a person answered the Artist profile text a step proposed (#214) |
| `design.step_fixing` | `designSessionId`, `number`, `round`, `failures`: the Design check failed after a step, so the creator is sent the failures to fix (at most 2 rounds) |
| `design.refine_started` | `designSessionId`, `siteId`, `artistId`: a Designer started refining the Site as it is, with no brief (Pro Plan steps, #216) |
| `design.creator_checkout_started` | `purchaseId`, `siteId`, `artistId`: a Workspace owner went to Stripe Checkout to pay for the AI site creator on a Site (#215) |
| `design.creator_asked` | `siteId`, `artistId`, `owners` (emailed), `buying` (`creator` or `steps`): a Designer asked the Workspace's owners to pay for the AI site creator or a step pack |
| `design.step_pack_checkout_started` | `purchaseId`, `siteId`, `artistId`: a Workspace owner went to Stripe Checkout to buy a step pack for a Site (#217) |
| `design.step_pack_granted` | `siteId`: we gave a Site a step pack without payment |
| `design.creator_granted` | `siteId`: we gave a Site the AI site creator without payment |
| `design.free_creator_used` | `siteId`, `artistId`: a Workspace owner used one of those free builds on a Site |
| `design.checked` | `siteId`, `designSessionId`, `pages` (Pages checked, each at two widths), `state` (`passed`, `failed`), `failures`, `rules` (axe rule ids, comma-separated): a Design check ran (#213) |
| `design.check_failed` | `siteId`, `designSessionId`, `reason` (`no-browser`, `unreachable`): a Design check couldn't run, so publishing waits for Check again (warn) |
| `design.check_page_unreachable` | `path`, `status`: the server browser couldn't load a Page's drafts preview for the Design check (warn; check `DESIGN_CHECK_ORIGIN`) |
| `design.check_broke` | `errorName`: the server browser or axe failed part way through a Design check (warn) |
| `design.check_browser_missing` | `errorName` when launching failed: no server browser for the Design check (error; set `CAPTURE_BROWSER_PATH` or install Chromium) |
| `design.step_failed` | `designSessionId`, `number`, `failure` (`refused`, `failed`, or `changed`: the Theme's CSS was edited by hand while the creator worked), `errorName` when it threw, `cutOff: true` for a step stuck working over 15 minutes and let go (done instead if its changes were already in the Drafts) (warn) |
| `design.steps_undone` | `designSessionId`, `to` (the step gone back to; 0: as built), `undone` (how many) |
| `design.model_failed` | `model`, `status`, `errorName`: a request to the model failed (warn) |
| `design.model_answer_unreadable` | `model`, `stopReason`: the model's answer could not be read as a design (warn) |
| `design.model_key_rejected` | `model`, `status`: the model service refused Band CMS's key (error) |

Request context fields (request id, Workspace and so on) are added to domain events too.

Not yet logged, because the features don't exist yet: request events for admin page views (admin pages still tag their errors with Workspace and Staff).

New features add their events here in the same pull request.

## Retired event names

- `billing.site_free` (until #271): the `billing:free-site` script set a Site's free period. A Platform owner now does it in the Platform admin: `platform.site.billing_changed`.
- `design.free_creators_granted` (until #272): free AI builds given by the `billing:free-creators` script. Now `platform.workspace.free_builds_given`.
