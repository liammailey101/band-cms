# All UI meets WCAG 2.2 AA

Every screen we build, the admin and every band Site, every Component and every Base template, meets WCAG 2.2 level AA. LL set this on 10 Dec 2026: it is what UK guidance points to, fans and staff with disabilities must be able to use the product, and an Artist's Site that excludes people reflects on them. Accessibility is part of "done" for every UI change, not a later audit.

CI checks it automatically: `tests/e2e/accessibility.test.ts` runs axe against each admin screen and a Site Page in a real browser, tabs through each admin screen checking that every focused control shows a visible outline, and fails the build on any problem. Automated checks catch only part of WCAG, so UI changes also get a manual pass for keyboard use, labels and headings, and colour contrast. Each new admin screen, and each Site Page or Component as they arrive, is added to the automated check in the same pull request.

Customers can restyle their Sites with Theme settings and their own CSS (#7, #8), which could break contrast. How the product guards against that is decided in those issues.
