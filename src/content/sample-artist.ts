import type { ComponentContext } from "../components/definition";
import type { LineupMember } from "./lineup";
import type { PressQuote } from "./press";
import { EMPTY_BOOKING, liveArtistProfile, type ArtistProfile } from "./artist-profile";
import { lineupOf } from "./lineup";
import { pressQuotesOf } from "./press";
import { EXAMPLE_ITEM_ID, SAMPLE_PARAGRAPHS, samplePictureId } from "./example-item";

/**
 * Sample content (CONTEXT.md) for the Artist Components: in a preview, each
 * part of the Artist profile, Line-up and press quotes the Artist hasn't
 * filled in yet shows obviously fake words and grey pictures, so a new
 * Site looks complete while it is designed. Live Sites show only what is
 * really there. Never stored.
 */

/** Stands in for a file the Artist hasn't added yet (the tech rider): a link to nowhere. */
export const SAMPLE_FILE_HREF = "#sample-file";

const SAMPLE_BOOKING = { name: "Sample booking agent", email: "booking@example.com", phone: "+44 20 7946 0000" };

/** The Artist profile as a Site shows it; in a preview, with Sample content wherever a part is empty. */
export async function siteArtistProfile(context: ComponentContext): Promise<ArtistProfile | null> {
  const { previewArtist } = context;
  // A wizard's preview may be for an Artist not made yet: its name, and Sample content for the rest.
  const profile = (await liveArtistProfile(context.db, context.artistId)) ?? (previewArtist ? blankProfile(previewArtist.name) : null);
  if (!profile || !context.isPreview) return profile;
  const photos = previewArtist?.photos.map((photo) => photo.id) ?? [];
  const booking = profile.booking.name || profile.booking.email || profile.booking.phone ? profile.booking : SAMPLE_BOOKING;
  return {
    ...profile,
    shortBio: profile.shortBio || "Sample short bio: lorem ipsum dolor sit amet, consectetur adipiscing elit.",
    longBio: profile.longBio.length > 0 ? profile.longBio : SAMPLE_PARAGRAPHS.map((text) => ({ type: "paragraph" as const, text })),
    genre: profile.genre || "Sample genre",
    heroImages: photos.length > 0 ? photos : profile.heroImages.length > 0 ? profile.heroImages : [samplePictureId(0)],
    socialLinks:
      profile.socialLinks.length > 0
        ? profile.socialLinks
        : [
            { label: "Instagram", url: "https://www.instagram.com/" },
            { label: "Facebook", url: "https://www.facebook.com/" },
            { label: "YouTube", url: "https://www.youtube.com/" },
          ],
    pressPhotos: profile.pressPhotos.length > 0 ? profile.pressPhotos : [0, 1, 2].map(samplePictureId),
    techRider: profile.techRider ?? SAMPLE_FILE_HREF,
    booking,
  };
}

function blankProfile(name: string): ArtistProfile {
  return { name, shortBio: "", longBio: [], genre: "", logo: null, heroImages: [], socialLinks: [], supporterLinks: [], pressPhotos: [], techRider: null, booking: EMPTY_BOOKING };
}

/** The Line-up as a Site shows it; in a preview, sample members while there are none. */
export async function siteLineup(context: ComponentContext): Promise<LineupMember[]> {
  const members = await lineupOf(context.db, context.artistId);
  if (members.length > 0 || !context.isPreview) return members;
  return ["Vocals", "Guitar", "Bass", "Drums"].map((role, i) => ({
    id: `${EXAMPLE_ITEM_ID.slice(0, -1)}${i + 1}`,
    artistId: context.artistId,
    name: `Sample member ${i + 1}`,
    role,
    photo: samplePictureId(i),
    bio: "Sample text: lorem ipsum dolor sit amet.",
    current: true,
    position: i,
    createdAt: context.now,
  }));
}

/** Press quotes as a Site shows them; in a preview, sample quotes while there are none. */
export async function sitePressQuotes(context: ComponentContext, limit: number): Promise<PressQuote[]> {
  const quotes = await pressQuotesOf(context.db, context.artistId, limit);
  if (quotes.length > 0 || !context.isPreview) return quotes;
  return ["Sample Magazine", "Sample Weekly"].slice(0, limit).map((outlet, i) => ({
    id: `${EXAMPLE_ITEM_ID.slice(0, -1)}${i + 1}`,
    artistId: context.artistId,
    outlet,
    quote: i === 0 ? "Sample quote: lorem ipsum dolor sit amet, the best band you'll hear this year." : "Sample quote: consectetur adipiscing elit.",
    link: null,
    date: null,
    createdAt: context.now,
  }));
}
