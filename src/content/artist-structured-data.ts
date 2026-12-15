import type { ArtistProfile } from "./artist-profile";

/**
 * The Artist as schema.org structured data (a MusicGroup), so search engines
 * know whose Site it is. The Site footer puts it on every Page as JSON-LD.
 */
export function musicGroup(profile: Pick<ArtistProfile, "name" | "shortBio" | "genre" | "socialLinks">) {
  return {
    "@context": "https://schema.org",
    "@type": "MusicGroup",
    name: profile.name,
    ...(profile.shortBio ? { description: profile.shortBio } : {}),
    ...(profile.genre ? { genre: profile.genre } : {}),
    ...(profile.socialLinks.length > 0 ? { sameAs: profile.socialLinks.map((link) => link.url) } : {}),
  };
}
