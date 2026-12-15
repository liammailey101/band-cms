import { parseThemePreference, THEME_COOKIE } from "@/admin/theme-preference";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, platformOrigin, seeOther } from "@/platform/request-context";

/** Remember this browser's Light, Dark or System choice for the Platform admin, then go back to the screen it was chosen on. */
export async function POST(request: Request) {
  return withRequestLog("platform.theme_chosen", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData().catch(() => new FormData());
    const theme = parseThemePreference(String(form.get("theme") ?? ""));
    // Only back to a path on this host, never anywhere a form could name.
    const back = String(form.get("back") ?? "");
    const response = seeOther(/^\/(?![/\\])[\x21-\x7e]*$/.test(back) ? back : "/");
    response.cookies.set(THEME_COOKIE, theme, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: platformOrigin(request.headers).startsWith("https:"),
      maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  });
}
