import { adminOrigin, adminPath, isCrossSitePost, seeOther } from "@/admin/request-context";
import { parseThemePreference, THEME_COOKIE } from "@/admin/theme-preference";
import { withRequestLog } from "@/observability/request-log";

type Context = { params: Promise<{ workspace: string }> };

/** Remember this browser's Light, Dark or System choice for the admin, then go back to the screen it was chosen on. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.theme_chosen", request, { workspaceSlug }, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData().catch(() => new FormData());
    const theme = parseThemePreference(String(form.get("theme") ?? ""));
    // Only back to a screen of this Workspace's admin, never anywhere a form could name.
    const back = String(form.get("back") ?? "");
    const plain = /^[\x21-\x7e]*$/.test(back);
    const home = adminPath(workspaceSlug);
    const response = seeOther(plain && (back === home || back.startsWith(`${home}/`)) ? back : home);
    response.cookies.set(THEME_COOKIE, theme, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: adminOrigin(request.headers).startsWith("https:"),
      maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  });
}
