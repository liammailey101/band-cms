import type { Metadata } from "next";
import Link from "next/link";
import { EPK_FIELDS, PROFILE_FIELDS, profileFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { ImageChecklist } from "@/admin/components/image-checklist";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { imageChecklistOptions, mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string }>;
};

export const metadata: Metadata = { title: "Artist profile" };

/** Edit the Artist profile: bios, logo, hero images, links and the press kit. Editors of the Artist and owners only. */
export default async function ArtistProfileScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const profile = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const chosen = [profile.logo, profile.techRider].filter((id): id is string => !!id);
  const [media, images] = await Promise.all([mediaPickerOptions(db, staff, slug, profile.id, chosen), imageChecklistOptions(db, staff, slug, profile.id, [...profile.heroImages, ...profile.pressPhotos])]);
  const error = workspaceErrorMessage(query.error);
  const invalid = error && query.field ? { field: query.field, message: error } : null;
  const values = profileFormValues(profile);
  const base = adminPath(slug, `/artists/${profile.id}`);

  return (
    <>
      <PageHeader title={`${profile.name}: profile`} back={{ href: adminPath(slug), label: "Artists" }}>
        Shown on every one of {profile.name}&apos;s Sites as soon as you save. Images come from the{" "}
        <Link href={`${base}/media`} className="underline underline-offset-4">
          media library
        </Link>{" "}
        and need alt text first. Workspace owners rename the Artist from its own page.
      </PageHeader>
      {query.saved ? <Notice className="mb-6">Saved. It is live on every Site.</Notice> : null}
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${base}/profile/save`} className="grid max-w-4xl gap-6">
        <SectionCard title="About">
          <div className="grid gap-4">
            <SettingsFields idPrefix="profile" fields={PROFILE_FIELDS} values={values} invalid={invalid} media={media} />
            <ImageChecklist
              id="profile-heroImages"
              name="heroImages"
              legend="Hero images"
              hint="Big banner pictures, up to 20. The Artist hero Component shows the first."
              options={images}
              chosen={profile.heroImages}
              error={invalid?.field === "heroImages" ? invalid.message : undefined}
            />
          </div>
        </SectionCard>
        <SectionCard title="Press kit (EPK)">
          <div className="grid gap-4">
            <ImageChecklist
              id="profile-pressPhotos"
              name="pressPhotos"
              legend="Press photos"
              hint="Photos the press may download, up to 20."
              options={images}
              chosen={profile.pressPhotos}
              error={invalid?.field === "pressPhotos" ? invalid.message : undefined}
            />
            <SettingsFields idPrefix="profile" fields={EPK_FIELDS} values={values} invalid={invalid} media={media} />
          </div>
        </SectionCard>
        <Button type="submit" className="justify-self-start">
          Save profile
        </Button>
      </form>
    </>
  );
}
