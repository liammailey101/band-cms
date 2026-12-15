import { problemsFromQuery } from "@/admin/forms/problems";
import { ArtistStepForm } from "@/admin/wizard/artist-step";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import { designableArtists } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("artist", searchParams);

/** Step 1, coming back to it: change the Artist or the kind of music. */
export default async function WizardArtistStep({ params, searchParams }: WizardPageProps) {
  const { staff, wizard, base, answered } = await loadWizard(params);
  return (
    <WizardFrame base={base} wizardId={wizard.id} step="artist" answered={answered} intro="Who the Site is for.">
      <ArtistStepForm
        action={`${base}/new-site/${wizard.id}/artist/save`}
        artists={await designableArtists(getDb(), staff)}
        isOwner={staff.isOwner}
        chosen={wizard.artistId ?? ""}
        newArtistName={wizard.newArtistName ?? ""}
        genre={wizard.genre}
        problems={problemsFromQuery(await searchParams)}
      />
    </WizardFrame>
  );
}
