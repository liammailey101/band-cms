# The admin uses shadcn/ui; band Sites use plain CSS

The admin screens are built with shadcn/ui (Radix primitives styled with Tailwind). LL chose it on 10 Dec 2026 over Mantine and MUI because its components are copied into our repo (`src/admin/ui`) rather than installed as a dependency, so we own and can change them, and Radix does much of the accessibility work (ADR 0006). The theme is one block of CSS variables in `app/admin/admin.css`, so a ready-made theme (for example from tweakcn) can be swapped in.

Tailwind is for the admin only. Band Sites never load it: their Components ship plain CSS with stable class names that customers' own CSS targets, in fixed cascade layers (#7, #8). Utility classes there would make customer CSS fragile.
