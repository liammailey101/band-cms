# Site chrome lives in a Site frame; only layout Components nest

Every Site needs a header, footer and announcement bar on every Page (#16). Rather than copy them onto each Page, or add a separate "site settings" form, each Site has one Site frame: a Page (`pages.is_frame`, at the never-served address `/_frame`) built from Components and published like any other. Its `page-content` Component marks where each Page's own Components go and renders the `<main>` landmark the skip link targets. Designers get one way of building everything, Drafts and previews work as they do for Pages, and Base templates can ship a frame. Header, footer and announcement bar can go only on the frame, once each; general Components can go there too.

Components nest only inside layout Components (section, columns), and one level deep at most: a section can hold columns, columns hold no layout Components. That covers the layouts in the Undertones site and the Base templates while keeping the builder screen and the stored shape simple: Drafts and published Pages stay a flat ordered list, each Component naming its parent (by id in a Draft, by position once published) and a slot (column). Anything whose parent is missing or not a layout Component shows on the Page itself rather than vanishing.

Until a Site's frame is first published, its Pages show without chrome. Moving a Component into or out of a layout Component, and one-off frames per Page, are left for later.

**Amended (Release 2, #186):** a Page may now be set to show without the Site frame, for the Link-in-bio page and splash-style Home takeovers. It is all or nothing (no one-off frames), and the skip link, cookie banner and links to the Legal pages still show after the Page (`.bc-legal-links`). Detail layouts always show in the frame.
