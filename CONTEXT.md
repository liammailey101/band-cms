# Band CMS

A hosted platform where management companies build and run the websites of every artist they manage, from one place.

## Language

### Accounts

**Workspace**:
One management company's account, holding every Artist it manages and everything belonging to them.
_Avoid_: Account, organisation, agency, tenant

**Artist**:
A solo act or a band managed within a Workspace.
_Avoid_: Band, act, client

### Platform

**Platform admin**:
The admin where we, the people running Band CMS, look after every Workspace, Site, Plan and bill. Separate from every Workspace's own admin.
_Avoid_: Site owner admin, back office, super admin

**Platform staff**:
People at Band CMS who can sign in to the Platform admin. Not Staff of any Workspace.
_Avoid_: Admins, operators, super users

**Platform owner**:
Platform staff who can do everything in the Platform admin, including giving free periods and Plans, suspending Workspaces, seeing business numbers and adding Platform staff.

**Platform support**:
Platform staff who help customers: they see Workspaces, answer help requests and use View as, but cannot change money, suspend a Workspace or see business numbers.

**Platform log**:
The record of every change made in the Platform admin: who made it, when, what changed and why. It can't be changed, is kept for 6 years, and a Workspace's owners see the entries about their Workspace in plain words.
_Avoid_: Audit trail, history

**Suspended Workspace**:
A Workspace whose Sites show only a plain "temporarily unavailable" page, and whose Staff can sign in, pay, see Billing and export but not publish. It happens by itself about two weeks after payment fails, or 30 days after an invited Workspace started without adding payment (unless its Sites are free), and Platform staff can suspend or lift one by hand with a reason. Paying lifts it at once; nothing is deleted.
_Avoid_: Disabled, locked, closed, cancelled

**Closed Workspace**:
A Workspace that has left Band CMS, closed by one of its owners on the Billing screen or by a Platform owner, or by itself after 6 months Suspended for non-payment. Billing stops at the end of the paid period and its Sites go offline at once. For 90 days a Platform owner can reopen it or download its Artist exports; then everything in it, Fans and media included, is deleted for good.
_Avoid_: Cancelled, deleted, archived

**View as**:
Platform staff seeing a Workspace's admin exactly as one of its owners would, read-only, to help them. Allowed only while the Workspace has given Support access, except that a Platform owner may in an emergency, giving a reason, when the Workspace's owners are emailed at once. Every use is logged where the Workspace's owners can see it.
_Avoid_: Impersonate, log in as, masquerade

**Support access**:
A Workspace owner's permission for Platform staff to use View as on their Workspace for the next 7 days, given on the Get help form or in their admin, and withdrawable at any time.
_Avoid_: Consent, access grant

**Help request**:
A Staff member's question to Band CMS from Get help, about their Workspace and optionally one Site. Platform staff answer it in the Platform admin, and replies go back and forth by email and show under Get help, until it is closed. Requests about a Site on Pro come first, due a reply within 1 working day; others within 3.
_Avoid_: Ticket, support case, enquiry (that is a visitor's message to an Artist)

### People and roles

**Staff**:
People who work in a Workspace, each holding a role per Artist. A Staff account belongs to exactly one Workspace.
_Avoid_: Users (as a catch-all), team members

**Workspace owner**:
Staff who control billing, Artists, Sites and invitations for the whole Workspace.

**Designer**:
Staff who shape Pages and Themes.

**Editor**:
Staff who add and change Content for the Artists they are assigned.

**Artist contributor**:
A member of the Artist given a login to edit that Artist's Content, but not its Pages or Theme. Off unless the Workspace turns it on for that Artist. While their Drafts need Approval they submit rather than publish, and cannot change what goes live on save (Artist profile, Line-up, press quotes, the hand-set order of galleries).
_Avoid_: Band user, artist login

**Artist export**:
Everything an Artist takes with it when it leaves its management company: all its Content as JSON plus the original of every media file, in one .zip archive a Workspace owner downloads. Not its Pages, Theme or Fans.
_Avoid_: Backup, data dump

**Line-up member**:
A person in an Artist's line-up, shown on its Sites with name, role, photo and bio, in an order Editors choose. Current or past. Content, not a login. Live as soon as saved (no Draft).
_Avoid_: Member, band member

**Artist profile**:
What an Artist says about itself, shared by all its Sites: short and long bio, genre, logo, hero images, social and supporter links, and its press kit (press photos, tech rider, booking contact). Live as soon as saved (no Draft).
_Avoid_: About page (a Page can show the profile, but is not it), bio

**Press quote**:
A line from the press about an Artist, with the outlet, a link to the article and its date. Live as soon as saved.
_Avoid_: Review, testimonial

**EPK**:
Electronic press kit: an ordinary Page built from the bio, Line-up, press quotes, press photos, tech rider, downloads and booking contact Components, for promoters and the press. Often kept out of search engines (a Page setting). The Undertones call theirs the press kit.
_Avoid_: Press page, one-sheet

### Fans

**Fan**:
A member of the public with an account on one Artist's fan club. The account works on every Site of that Artist and on no other Artist's Sites. Fans join and sign in with an emailed link (no passwords); the same email on another Artist is a separate Fan. A Fan's email opt-in is stored with the date they confirmed it by using their emailed link (double opt-in).
_Avoid_: Member, user, subscriber

**Fan club**:
An Artist's set of Fans and the perks they get, such as a membership card, presale codes and fan stories.
_Avoid_: Membership, community

**Member number**:
A Fan's number in their Artist's Fan club, given in the order Fans join (from 1; a number is now and then skipped, never reused) and shown on their membership card. A Fan of two Artists has a number in each.

**Presale code**:
A code Staff give an Artist's Fans for early tickets. Only signed-in Fans of that Artist see it, on any of its Sites, until its last day.
_Avoid_: Discount code, voucher

**Fan story**:
A story a signed-in Fan sends from an Artist's Site, with up to four photos (each described for screen readers) and optionally the Gig it is about. It shows on the Artist's Sites only once an owner or Editor approves it, and they can decline it or take it down later.
_Avoid_: Memory, testimonial, post

**Fan data request**:
A Fan's UK GDPR request handled by Staff: the Artist's whole Fan list downloaded with consent records, one Fan's data downloaded to send them, or one Fan deleted with their personal data. Each is recorded, naming the Fan only by member number.

**Mailing list**:
An Artist's list in its own Mailchimp account (an audience) or Kit account (a form), connected by Staff with the account's API key. The Mailing list sign-up Component sends visitors' addresses there. Separate from the Fan club: signing up makes nobody a Fan.
_Avoid_: Newsletter (as a separate concept), subscribers list

**Content import**:
Adding many items of one Content type at once from a spreadsheet (CSV or Excel): Staff upload it, match its columns to the type's fields, check every row (seeing which would be left out and why), then import them as Drafts or published. Each row passes the same checks as the admin's own forms; images are named by their file name in the media library.
_Avoid_: Bulk upload, migration (the one-off Undertones move is the Undertones migration)

**Enquiry**:
A message a visitor sends with an Enquiry form Component (contact, booking, "price me a gig"): the visitor's email address and their answers to the questions the form's Designer wrote. It is emailed to the address the form names, with replies going to the visitor (a form with no address, set to keep enquiries in the admin only, emails nothing), and kept for the Artist's owners and Editors under Enquiries until they delete it.
_Avoid_: Submission, message, lead

**Fan invitation**:
A Fan's email to a friend with a link to join the Artist's Fan club. The friend, once joined with that address, is recorded as invited by that Fan. The email never names the Fan who sent it, and an address gets at most one a week per Fan club.

### Sites

**Cookie choice**:
A visitor's choice on one Site, made in the cookie banner, on a player or on the cookie page: all cookies, or essential only. Until they choose, the banner shows and players from other services (which set cookies) stay unloaded.
_Avoid_: Consent mode, GDPR banner

**Legal pages**:
The privacy notice, cookie page and accessibility statement every Site shows at /privacy, /cookies and /accessibility, written from the Site's legal settings (who runs it, how to reach them) and the services its live Pages use, whenever shown. A Page of the Site's own at the same address replaces one.
_Avoid_: Policy pages, terms

**Site**:
One website with its own address, belonging to an Artist. An Artist can have several, such as a main site and a tour microsite.
_Avoid_: Website, microsite (as a separate concept), project

**Main Site**:
The one Site an Artist marks as its main website. Social posts link to items there unless Staff pick another of the Artist's Sites.
_Avoid_: Primary site, home site

**Page**:
A single addressable page of a Site, made of an ordered stack of components. Its settings can keep it out of search engines (noindex) while visitors can still open it. A Site's live Page at /not-found is its Page not found: shown, in the Site frame, with a 404 at any address with nothing there.

**Detail layout**:
The Page design a Site uses for every item of one Content type, such as every release or every news post, filled with that item's data. Each Content type has one main Detail layout per Site. A Site can also give one tag of News posts a Detail layout of its own, at its own URL pattern (such as live reviews at `/tour-dates/reviews/{slug}`); a post with that tag shows only there (with several such tags, the first by name), and posts with none of those tags use the main one. Chosen for #80 over a new field on News posts, so it adds no new word.
_Avoid_: Template, single page, item page

**Component**:
A configurable building block placed on a Page, such as a paged news list or photo gallery. Everything on a Site lives inside a Component.
_Avoid_: Block, widget, module, section (section is one kind of Component)

**Layout Component**:
A Component that holds other Components: a section (a band across the Page) or columns. They are the only Components Designers can put others in, one level deep at most: a section can hold columns, columns hold no layout Components. (The Site frame's Page content holds each Page's own Components, but nothing can be added to it.)
_Avoid_: Container, row, block group

**Site frame**:
The Components shown around every Page of a Site, such as its header, announcement bar and footer, built and published like a Page. Each Page's own Components show where the frame's Page content Component sits. One per Site.
_Avoid_: Layout (that is the Detail layout), master page, chrome, template

**Site search**:
Searching one Artist's published Content from one of its Sites; each result links to the item's address on that Site, through its Detail layout.
_Avoid_: Global search, find

**Audio player**:
A player on a Plus Site that keeps playing while a visitor moves between its Pages. It plays only audio the Artist uploaded to its media library (whole tracks or clips, attached to Release tracks), never another service's player, and never starts by itself.
_Avoid_: Music player, jukebox, playlist widget

**Site analytics**:
What visitors do on a Plus Site, counted by Band CMS without cookies: page views, visitors, where they came from, and actions such as Fan club joins, mailing list sign-ups, ticket and Listen clicks and visits from Social posts. Seen per Site and across the Workspace.
_Avoid_: Stats, tracking, Google Analytics

**Link-in-bio page**:
The Page an Artist links to from its Instagram and TikTok bios: an ordinary Page at /links that every Plus Site is given, built from Components that keep themselves up to date (latest Release, next Gigs, newest news, social links), which Designers can change like any Page and may show without the Site frame.
_Avoid_: Linktree, bio link, landing page

**Home takeover**:
A Page of a Plus Site that Designers set to show at the Site's home address from a start time to an end time, such as a launch page with a countdown and an "Enter site" link; the usual home Page returns by itself when it ends. It is also how a Site has a splash page.
_Avoid_: Splash page, launch page, landing page (as separate features)

**Site wireframe**:
The look-free structure around every Page of a Site: its header, navigation, footer and how its home Page is laid out (such as a top bar, a centred masthead or a side nav). The AI site creator picks one for each Design direction; it has no colours, fonts or decoration of its own.
_Avoid_: Base template, theme, layout

**Page wireframe**:
One of a few look-free arrangements of Components for one kind of Page, such as a gig list laid out as dated rows, as a table, or with the next gig as a banner. The AI site creator picks one for each Page; a Designer can later try another for that Page and keep the Site's look.
_Avoid_: Template, layout, variant

**Style example**:
A finished look, written as custom CSS with its colours and fonts, that the AI site creator studies when it writes a Site's look. The ten looks of the retired styled templates are kept this way; customers never see or pick one.
_Avoid_: Base template, theme, preset

**Design brief**:
What a Designer gives the AI site creator to start a design for one Site: what the Site is for, which features it has, text ideas, up to five images and up to five reference sites (a pasted link, which Band CMS screenshots itself, or uploaded screenshots), each image and reference with the Designer's note on what they like about it or should take from it. References are inspiration only; nothing is copied from them, except one the Designer marks as the Artist's own current site (confirming the Artist owns it), whose look the creator then matches as closely as it can. Images are inspiration only too, never placed on the Site.
_Avoid_: Prompt, mood board, requirements

**Design direction**:
One of three different looks the AI site creator first offers for a Design brief, each a Site wireframe and a Page wireframe for every Page, with the whole look written as custom CSS, shown as a home page preview whose other Pages can be opened too. The Designer picks one, asks for a mix of them, or asks for one with another Site wireframe, before the creator builds out every Page.
_Avoid_: Option, variant, concept

**New Site wizard**:
The only way a new Site is made: guided steps that gather a Design brief (which Artist, a new one if an owner is making it; photos for the Site; what the Site is for; which features it has; text ideas; images and reference sites; answers to design questions the creator asks), then show three Design directions. Nothing is saved as a Site, Artist or photo until an owner builds a direction; until then it is a draft that can be left and resumed. An existing Site runs the same steps from its look to get a new design (a redesign): anyone who may design the Site builds a direction into its Drafts and a new version of its look, keeping its addresses and Content, and nothing changes for visitors until it is published.
_Avoid_: Onboarding, setup, site generator

**Design session**:
One Site's work with the AI site creator: its Design brief, the Design directions offered, and every step since, each step being one suggestion from the Designer (typed, optionally aimed at a clicked part of the preview, or an upload) and the change the creator made to the Site's Drafts in answer. If asked for words by someone who may add Content (never a Designer, for whom the preview's Sample content stands in), the creator may also start new News posts as Drafts (marked as written by AI) and propose Artist profile text, which is saved only when a person who may edit the profile accepts it; it never changes existing Content. Any step can be undone, back to any earlier point. Nothing in it is live until the Designer publishes.
_Avoid_: Chat, conversation, AI job

**Creator ask**:
A question or a request for a file (such as a wide photo for the home banner) that the AI site creator puts to the Designer whenever it needs one, in the New Site wizard or during any step, at most two per step. The Designer answers, uploads, or lets the creator choose; the step carries on either way. Open asks wait for the Designer on the Site's look and in a draft wizard.
_Avoid_: Prompt, request, blocker

**Design check**:
The accessibility check (WCAG 2.2 AA, at desktop and phone width, with Sample content) of a Site designed with the AI site creator, run after it is built and after every step. The creator fixes what fails before the step is shown; what it can't fix is listed in plain words, and the Site's Pages and Theme can't be published until a Design check of them as they are now passes.
_Avoid_: Audit, scan, lint

**Creator purchase**:
Paying for a design sprint with the AI site creator on one Site: a one-off charge that only a Workspace owner can approve (a Designer asks them). Every Site's first design is free without it: the New Site wizard's directions (within limits), the build, and a small number of steps after it. From the payment it opens 30 days of building, more briefs and steps, with a fair-use cap on steps in all and in any hour; at a cap, steps pause until another allowance applies. We may give a Workspace some Creator purchases free (a "free build"), which its owners use on Sites of their choosing.
_Avoid_: AI fee, AI subscription

**Step pack**:
A fixed number of extra AI steps bought for one Site, on any Plan, by a Workspace owner (a Designer asks them). Its steps are used only once a new Site's free steps, the Creator purchase's days and the Pro Plan's steps for the month are used or absent, and any left expire a year after it was bought.
_Avoid_: Top-up, credits

**Sample content**:
Obviously fake items (lorem ipsum text, grey placeholder pictures) that fill a Component with nothing to show, such as a news list on a Site whose Artist has no news yet, in previews only. Never saved as the Artist's Content, never shown on a live Site, and gone once real Content exists.
_Avoid_: Placeholder Content, dummy data, demo content

**Theme**:
The look of one Site: its design tokens and custom CSS. On Sites designed with the AI site creator the tokens stay at a plain greyscale default and the whole look is custom CSS; nobody picks colours or fonts by hand. Staff see it as the Site's look.
_Avoid_: Skin, style, template

**Billed Site**:
A Site the Workspace pays for this month: every Site, unless we have marked it free for a period (such as the pilot's free first year). The bill is each billed Site at its Plan's price, with volume discounts.
_Avoid_: Seat, licence

**Plan**:
What one Site is billed at: Standard; Plus, which adds social posting, the audio player, analytics and the other Plus features to that Site only; or Pro, which is everything in Plus with a monthly allowance of AI site creator steps (not carried over, usable whether or not the Site bought the AI site creator) and priority support. Chosen per Site, so one Workspace can pay for a mix; volume discounts count every billed Site whatever its Plan. Moving a Site back to Standard stops its Plus features but deletes nothing (past Site analytics are kept, booked Home takeovers are cancelled), after Staff see what will stop.
_Avoid_: Tier, subscription, package

**Saved theme**:
A Theme a Workspace has kept for reuse. Starting a Site from it copies it, so later changes to the Saved theme never alter existing Sites.
_Avoid_: Shared theme, master theme

### Social media

**Social account**:
An Artist's Instagram account, Facebook Page or TikTok account, connected by Staff through the network's own sign-in so nobody at Band CMS handles the band's passwords. Band CMS never connects to X; an X profile can still be one of the Artist's social links.
_Avoid_: Channel, profile, integration

**Social post**:
A post about one live Content item, sent from Band CMS to some of the Artist's Social accounts, now or at a set time, with its text editable per network. Made when the item is published (the networks pre-ticked from the Artist's defaults) or later with Post again, as often as Staff like. It links to the item on the Artist's Main Site, or another of its Sites Staff pick. Waits for Approval when the item does. Only for an Artist whose Main Site is on the Plus Plan.
_Avoid_: Share, tweet, cross-post

**Social feed**:
An Artist's recent Instagram posts shown on its Sites by the Social feed Component, copied and served by the Site so nothing loads from Instagram and visitors are not tracked.
_Avoid_: Instagram widget, embed

### Content

**Content**:
The material an Artist publishes (gigs, releases, news, galleries and the like). It belongs to the Artist, so every one of that Artist's Sites can show it.
_Avoid_: Site content, posts (as a catch-all)

**Media**:
Images, videos, audio and files in an Artist's media library. Like Content it belongs to the Artist: any of that Artist's Sites can use it, no other Artist's can. An image can carry alt text, a caption and a photo credit, which Components such as Press photos show.
_Avoid_: Assets, uploads, files (as a catch-all)

**Media tag**:
A word an Artist's Media is found by in the admin ("live", "1979 tour"). Each Artist has its own; photos and videos need at least one. Separate from the tags on News posts, which Sites show and filter by.
_Avoid_: Label, category, keyword

**News post**:
A dated piece of news (title, summary, text, cover image, tags, and optionally who wrote it, shown as "By" and the name after its date) written for an Artist and shown on every Site of that Artist that lists news. Published with a time to come, it is scheduled and appears by itself when that time arrives.
_Avoid_: Article, blog post, update

**Gig**:
One show by an Artist, with its date, venue, tickets, support acts and set list. Upcoming until its date has passed (UK time), then in the gig archive.
_Avoid_: Show, event, concert, tour date

**Release**:
A record by an Artist (album, EP, single, live album, compilation or other) with its release date, label, artwork, tracklist and lyrics, streaming and buy links, smart link, pre-save link, story, credits and personnel. Shown on Sites once published, even before its release date, when Listen buttons become Pre-save.
_Avoid_: Record, album (for all kinds), product

**Song**:
One song of an Artist, with who wrote it, notes about it and its lyrics, at its own address on Sites with a Song layout and listed A to Z. Content in its own right, because the same song is on many Releases: a Release's track links to the Song of the same title, ignoring case, punctuation and a version note in brackets at the end ("Teenage Kicks (Live)" is the Song "Teenage Kicks"), and a Song's page lists the Releases it is on. A track's own lyrics stay with that Release. Songs have no date, so a Song layout's URL pattern has no year or month.
_Avoid_: Track (one Song's place on a Release), composition

**Smart link**:
One link for a Release that sends each fan to their own streaming service. Where set, Listen buttons use it ahead of the per-service links.
_Avoid_: Fan link, link-in-bio (a different, later feature)

**Photo gallery**:
Photos of an Artist from its media library, in an order Editors choose, each with a caption and credit, under a title, date and optional description (shown on the gallery's own page). Shown on Sites as a grid, masonry, carousel or rows with a lightbox, and listed with covers (and small previews) and photo counts, newest first or in a hand-set order: Editors put the Artist's galleries in order on one screen, live at once, and lists set to that order follow it, with galleries added later after them, newest first. Deleting one leaves its photos in the media library.
_Avoid_: Album (that is a Release), slideshow

**Video gallery**:
Videos of an Artist, each embedded from YouTube or Vimeo or uploaded to its media library, in an order Editors choose, each with a title, description and optional date, under a gallery title, date and description. Shown on Sites as players in a list or grid, or as posters playing in a pop-up, and listed with covers (the first YouTube video's still when none is chosen), dates and descriptions, newest first or in a hand-set order, as Photo galleries are. Uploaded videos need a WebVTT captions file before the gallery can be published (WCAG 1.2.2). Deleting one leaves its uploads in the media library.
_Avoid_: Playlist, channel

**Picked videos**:
Single YouTube or Vimeo videos an Editor picks, by link, from any of an Artist's published Video galleries, shown on a Page in the order picked, or the newest few when none are picked. Each shows as a poster (YouTube's still, trimmed of black bars and served by the Site) that plays the video in a pop-up player, so nothing loads from YouTube or Vimeo until a visitor plays one.
_Avoid_: Featured videos, playlist

**Bandsintown sync**:
An Artist's upcoming Gigs brought in from its Bandsintown for Artists account, connected by Staff with the API key Bandsintown gives that Artist. Runs every few hours and on "Sync now". New events become Gigs (live or Drafts, per Artist; a Gig lacking what it needs to be published is always a Draft); untouched synced Gigs follow Bandsintown's changes, unless they would leave a live Gig lacking something, when they wait for Staff; a synced Gig edited by hand keeps the edit, and Bandsintown's changes wait for Staff to take or keep them. A synced Gig that Staff delete is not brought back.
_Avoid_: Import (that is the one-off spreadsheet import), feed

**Old address**:
An address a Site answered at before and still sends visitors on from, permanently: a live Content item's URL name from before it changed (kept by itself, on every Site of the Artist), or a Redirect.
_Avoid_: Alias, legacy URL

**Redirect**:
One of a Site's old addresses that Designers list, such as a previous site's pages, with where each now goes: an address on the Site, another website, or a Content item by its URL name. Live on save; a Page or Content item at the same address wins.
_Avoid_: Rewrite, forward

**URL pattern**:
The address shape a Detail layout gives its items on a Site, such as `/news/{slug}` or `/news/{year}/{month}/{slug}`, where `{slug}` is the item's URL name.
_Avoid_: Route, permalink

**Draft**:
Content or a Page change saved but not visible on any Site.

**Approval**:
A Staff decision that lets a Draft from an Artist contributor (or a Fan story) go live. Whether contributors need it is set per Artist (on by default). Owners and the Artist's Editors approve or send back, with a note, from the Approval queue; Fan stories there are approved or declined (Fans get no note).
_Avoid_: Moderation, review

### Shop

**Payout account**:
The Stripe account that receives an Artist's shop money: the Workspace's own, by default, or the Artist's.
_Avoid_: Merchant account, bank account
