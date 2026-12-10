# All UI meets WCAG 2.2 AA

Every screen we build, the admin and every band Site, every Component and every Base template, meets WCAG 2.2 level AA. LL set this on 10 Dec 2026: it is what UK guidance points to, fans and staff with disabilities must be able to use the product, and an Artist's Site that excludes people reflects on them. Accessibility is part of "done" for every UI change, not a later audit.

CI checks it automatically: `tests/e2e/accessibility.test.ts` runs axe against each admin screen and a Site Page in a real browser and fails the build on any violation, and checks keyboard basics such as the skip link. Automated checks catch only part of WCAG, so UI changes also get a manual pass for keyboard use, visible focus, labels and headings, and colour contrast. New screens and Components add themselves to the automated check.

Because customer CSS can override a Site's look, Theme settings and the customer CSS editor (#7, #8) must warn when a choice breaks contrast, rather than silently allow it.
