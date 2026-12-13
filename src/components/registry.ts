import type { PublishedPage } from "../sites/load-page";
import type { ContentType } from "../db/schema";
import type { ComponentDefinition } from "./definition";
import {
  gigArchiveComponent,
  gigGalleryComponent,
  gigHeaderComponent,
  gigNextComponent,
  gigOnThisDayComponent,
  gigSetListComponent,
  gigSupportComponent,
  gigUpcomingComponent,
} from "./gigs";
import {
  releaseArtworkComponent,
  releaseCreditsComponent,
  releaseDiscographyComponent,
  releaseHeaderComponent,
  releaseLatestComponent,
  releaseLinksComponent,
  releaseStoryComponent,
  releaseTracklistComponent,
} from "./releases";
import { photoGalleryComponent, photoGalleryHeaderComponent, photoGalleryListComponent } from "./photo-galleries";
import { videoGalleryComponent, videoGalleryHeaderComponent, videoGalleryListComponent } from "./video-galleries";
import { videoPicksComponent } from "./video-picks";
import { songHeaderComponent, songListComponent, songLyricsComponent, songNotesComponent, songReleasesComponent } from "./songs";
import {
  artistBioComponent,
  artistHeroComponent,
  artistLinksComponent,
  bookingContactComponent,
  downloadsComponent,
  lineupGridComponent,
  pressPhotosComponent,
  pressQuotesComponent,
  techRiderComponent,
} from "./artist";
import { imageComponent } from "./image";
import { columnsComponent, dividerComponent, pageContentComponent, sectionComponent, spacerComponent } from "./layout";
import { backLinkComponent, breadcrumbsComponent } from "./breadcrumbs";
import { buttonComponent, callToActionComponent, embedComponent, heroBannerComponent } from "./media-blocks";
import { linkListComponent } from "./link-list";
import { countdownComponent } from "./countdown";
import { announcementBarComponent, footerComponent, headerComponent, socialIconsComponent } from "./site-chrome";
import { newsLatestComponent, newsListComponent, newsPostBodyComponent, newsPostCoverComponent, newsPostHeaderComponent } from "./news";
import { imageIdsIn, richTextComponent } from "./rich-text";
import { searchBoxComponent, siteSearchComponent } from "./search";
import { legalPageComponent } from "./legal";
import { mailingListComponent } from "./mailing-list";
import { socialFeedComponent } from "./social-feed";
import { enquiryFormComponent } from "./enquiry-form";
import { fanClubComponent } from "./fan-club";
import { fanStoriesComponent } from "./fan-stories";
import { fanInviteComponent, membershipCardComponent, presaleCodesComponent } from "./fan-member-area";
import { audioPlayerComponent } from "./audio-player-component";

/** A set of Component types, by stored type name. */
export class ComponentRegistry {
  private readonly byType = new Map<string, ComponentDefinition>();

  constructor(definitions: ComponentDefinition[]) {
    for (const definition of definitions) {
      if (this.byType.has(definition.type)) throw new Error(`Component type ${definition.type} registered twice`);
      this.byType.set(definition.type, definition);
    }
  }

  get(type: string) {
    return this.byType.get(type) ?? null;
  }

  all() {
    return [...this.byType.values()];
  }

  /** The Components a Designer may add to a Page: the general ones, plus those for the item when it is that Content type's Detail layout. */
  offeredOn(detailOf: ContentType | null) {
    return this.all().filter((definition) => (!definition.detailOf || definition.detailOf === detailOf) && definition.frame !== "fixed");
  }
}

/** The Component library. To add a Component, define it (see definition.ts) and list it here; nothing else changes. */
export const componentRegistry = new ComponentRegistry([
  sectionComponent,
  columnsComponent,
  spacerComponent,
  dividerComponent,
  headerComponent,
  announcementBarComponent,
  footerComponent,
  pageContentComponent,
  richTextComponent,
  imageComponent,
  heroBannerComponent,
  buttonComponent,
  callToActionComponent,
  breadcrumbsComponent,
  backLinkComponent,
  embedComponent,
  socialIconsComponent,
  socialFeedComponent,
  linkListComponent,
  countdownComponent,
  siteSearchComponent,
  fanClubComponent,
  membershipCardComponent,
  presaleCodesComponent,
  fanInviteComponent,
  audioPlayerComponent,
  fanStoriesComponent,
  searchBoxComponent,
  legalPageComponent,
  mailingListComponent,
  enquiryFormComponent,
  newsListComponent,
  newsLatestComponent,
  newsPostHeaderComponent,
  newsPostCoverComponent,
  newsPostBodyComponent,
  gigUpcomingComponent,
  gigNextComponent,
  gigArchiveComponent,
  gigOnThisDayComponent,
  gigHeaderComponent,
  gigSupportComponent,
  gigSetListComponent,
  gigGalleryComponent,
  releaseDiscographyComponent,
  releaseLatestComponent,
  releaseLinksComponent,
  releaseHeaderComponent,
  releaseArtworkComponent,
  releaseTracklistComponent,
  releaseStoryComponent,
  releaseCreditsComponent,
  photoGalleryComponent,
  photoGalleryListComponent,
  photoGalleryHeaderComponent,
  videoGalleryComponent,
  videoGalleryListComponent,
  videoGalleryHeaderComponent,
  videoPicksComponent,
  songListComponent,
  songHeaderComponent,
  songNotesComponent,
  songLyricsComponent,
  songReleasesComponent,
  artistHeroComponent,
  artistBioComponent,
  lineupGridComponent,
  pressQuotesComponent,
  artistLinksComponent,
  pressPhotosComponent,
  downloadsComponent,
  techRiderComponent,
  bookingContactComponent,
]);

/** The media ids a Page's Components refer to through their media settings and the photos in their rich text, to load before rendering. */
export function mediaIdsOf(page: { components: { type: string; props: unknown }[] }, registry: ComponentRegistry = componentRegistry): string[] {
  return page.components.flatMap((placed) => {
    const definition = registry.get(placed.type);
    const props = (placed.props ?? {}) as Record<string, unknown>;
    const fields = definition?.fields ?? [];
    return [
      ...fields
        .filter((field) => field.kind === "media")
        .map((field) => props[field.name])
        .filter((value): value is string => typeof value === "string" && value !== ""),
      // Photos placed in rich text settings.
      ...fields.filter((field) => field.kind === "rich-text").flatMap((field) => imageIdsIn(props[field.name])),
    ];
  });
}
