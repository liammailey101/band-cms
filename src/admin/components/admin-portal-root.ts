/**
 * Where admin portals (such as the media browser) go: inside the element that carries the admin's
 * theme (`data-theme`, app/admin/layout.tsx), because the theme's colour tokens are defined there.
 * A portal straight into <body> has no background and black text in every theme (#252).
 */
export function adminPortalRoot(): Element {
  return document.querySelector("[data-theme]") ?? document.body;
}
