import { SaveBar } from "@/admin/components/save-bar";
import type { Metadata } from "next";
import Link from "next/link";
import { EPK_FIELDS, PROFILE_FIELDS, profileFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { MediaPickList } from "@/admin/components/media-pick-list";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Artist profile", await searchParams) };
}

/** Edit the Artist profile: bios, logo, hero images, links and the press kit. Editors of the Artist and owners only. */
export default async function ArtistProfileScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const profile = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const chosen = [profile.logo, profile.techRider, ...profile.heroImages, ...profile.pressPhotos].filter((id): id is string => !!id);
  const media = await mediaPickerOptions(db, staff, slug, profile.id, chosen);
  const picked = (ids: string[]) => ids.flatMap((id) => media.chosen.filter((item) => item.id === id && item.kind === "image"));
  const problems = problemsFromQuery(query);
  const problemWith = (field: string) => problems.find((p) => p.field === field)?.message;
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
      <FormChecks idPrefix="profile" problems={problems}>
        <form method="post" action={`${base}/profile/save`} noValidate className="grid max-w-4xl gap-6">
          <SectionCard title="About">
            <div className="grid gap-4">
              <SettingsFields idPrefix="profile" fields={PROFILE_FIELDS} values={values} problems={problems} media={media} />
              <MediaPickList
                id="profile-heroImages"
                name="heroImages"
                legend="Hero images"
                hint="Big banner pictures, up to 20. The Artist hero Component shows the first."
                accept="image"
                initial={picked(profile.heroImages)}
                browse={media.browse}
                upload={media.upload}
                error={problemWith("heroImages")}
              />
            </div>
          </SectionCard>
          <SectionCard title="Press kit (EPK)">
            <div className="grid gap-4">
              <MediaPickList
                id="profile-pressPhotos"
                name="pressPhotos"
                legend="Press photos"
                hint="Photos the press may download, up to 20."
                accept="image"
                initial={picked(profile.pressPhotos)}
                browse={media.browse}
                upload={media.upload}
                error={problemWith("pressPhotos")}
              />
              <SettingsFields idPrefix="profile" fields={EPK_FIELDS} values={values} problems={problems} media={media} />
            </div>
          </SectionCard>
          <SaveBar>
            <Button type="submit">Save profile</Button>
          </SaveBar>
        </form>
      </FormChecks>
    </>
  );
}
