/**
 * Where admin portals (such as the media browser) go: inside the element that carries the admin's
 * theme (`data-theme`, app/admin/layout.tsx), because the theme's colour tokens are defined there.
 * A portal straight into <body> has no background and black text in every theme (#252), so there is
 * no fallback to it.
 */
export function adminPortalRoot(): Element {
  const themed = document.querySelector("[data-theme]");
  if (!themed) throw new Error("No [data-theme] element: admin portals must render inside the admin layout");
  return themed;
}
