import type { NextResponse } from "next/server";
import { requestOrigin } from "../routing/http";

/**
 * A visitor's cookie choice on one Site (UK PECR): "all" lets third-party
 * players that set cookies load; "essential" keeps to the cookies the Site
 * needs to work. No choice yet shows the cookie banner, and players stay
 * unloaded as if "essential".
 */
export const CONSENT_COOKIE = "bc_consent";
export const CONSENT_CHOICES = ["all", "essential"] as const;
export type ConsentChoice = (typeof CONSENT_CHOICES)[number];

/** How long a choice is remembered before the banner asks again: six months. */
export const CONSENT_DAYS = 182;

/** Where the banner and players post a choice. */
export const CONSENT_PATH = "/_consent";

export function parseConsent(value: string | undefined | null): ConsentChoice | null {
  return CONSENT_CHOICES.find((choice) => choice === value) ?? null;
}

export function setConsentCookie(response: NextResponse, request: Request, choice: ConsentChoice, now = new Date()) {
  response.cookies.set(CONSENT_COOKIE, choice, {
    // Read only by the server, which renders players or placeholders.
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(request.headers).startsWith("https:"),
    path: "/",
    expires: new Date(now.getTime() + CONSENT_DAYS * 24 * 60 * 60 * 1000),
  });
}
