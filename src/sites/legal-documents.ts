/**
 * The generated legal pages every Site has (src/sites/site-legal.ts), and
 * where they live. Kept free of imports, since Components and routing both
 * need these at load time.
 */
export const LEGAL_DOCUMENTS = ["privacy", "cookies", "accessibility"] as const;
export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number];

export const LEGAL_TITLES: Record<LegalDocument, string> = {
  privacy: "Privacy notice",
  cookies: "Cookies",
  accessibility: "Accessibility statement",
};

/** Where each generated page lives on every Site. */
export const LEGAL_PATHS: Record<LegalDocument, string> = { privacy: "/privacy", cookies: "/cookies", accessibility: "/accessibility" };

export function legalDocumentAt(path: string): LegalDocument | null {
  return LEGAL_DOCUMENTS.find((document) => LEGAL_PATHS[document] === path) ?? null;
}
