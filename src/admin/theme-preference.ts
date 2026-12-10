import { cookies } from "next/headers";

/** The admin's colour theme as each browser chose it: light, dark, or following the device (the default). */
export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** The cookie holding the choice, so the server renders the right theme with no flash. */
export const THEME_COOKIE = "bc-admin-theme";

export function parseThemePreference(value: string | undefined | null): ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : "system";
}

/** This browser's choice, for the admin layout to put on the page. */
export async function themePreference(): Promise<ThemePreference> {
  return parseThemePreference((await cookies()).get(THEME_COOKIE)?.value);
}
