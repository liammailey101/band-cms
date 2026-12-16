import { problemsFromQuery } from "@/admin/forms/problems";
import { ArtistStepForm } from "@/admin/wizard/artist-step";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import { designableArtists } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("artist", searchParams);

/** Step 1, coming back to it: change the Artist or the kind of music. */
export default async function WizardArtistStep({ params, searchParams }: WizardPageProps) {
  const { staff, wizard, base } = await loadWizard(params);
  // A redesign (#301) is for its Site's Artist: only the kind of music can change.
  const artists = wizard.siteId ? [{ id: wizard.artistId ?? "", name: wizard.artistName }] : await designableArtists(getDb(), staff);
  return (
    <WizardFrame base={base} wizard={wizard} step="artist" intro={wizard.siteName ? `A new design for ${wizard.siteName}, the Site of ${wizard.artistName}.` : "Who the Site is for."}>
      <ArtistStepForm
        action={`${base}/new-site/${wizard.id}/artist/save`}
        artists={artists}
        isOwner={staff.isOwner && !wizard.siteId}
        chosen={wizard.artistId ?? ""}
        newArtistName={wizard.newArtistName ?? ""}
        genre={wizard.genre}
        problems={problemsFromQuery(await searchParams)}
      />
    </WizardFrame>
  );
}
