import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { ArtistStepForm } from "@/admin/wizard/artist-step";
import { WizardFrame, stepTitle } from "@/admin/wizard/wizard-frame";
import { getDb } from "@/db/client";
import { designableArtists, mayStartWizard } from "@/wizard/site-wizards";

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems(stepTitle("artist"), await searchParams) };
}

/** Step 1 of a new New Site wizard: sending it starts the wizard. */
export default async function NewWizardArtistStep({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  if (!(await mayStartWizard(db, staff))) notFound();
  return (
    <WizardFrame base={adminPath(slug)} wizardId={null} step="artist" answered={new Set()} intro="Start with who the Site is for.">
      <ArtistStepForm
        action={adminPath(slug, "/new-site/start")}
        artists={await designableArtists(db, staff)}
        isOwner={staff.isOwner}
        chosen={query.artist ?? ""}
        newArtistName=""
        genre=""
        problems={problemsFromQuery(query)}
      />
    </WizardFrame>
  );
}
