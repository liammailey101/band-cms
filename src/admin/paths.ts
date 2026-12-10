/** Public path of an admin screen on the admin host, e.g. adminPath("midnight-mango", "/sign-in"). */
export function adminPath(workspaceSlug: string, subpath = "") {
  return `/${workspaceSlug}${subpath}`;
}
