import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { Button } from "@/admin/ui/button";
import { PhotoThumbs } from "@/admin/wizard/photo-thumbs";
import { WizardFrame, stepHref } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { SITE_FEATURES, SITE_PURPOSES } from "@/wizard/site-features";
import type { WizardStepId } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("check", searchParams);

/** Check your answers (GOV.UK pattern): every answer with a Change link, before the designer starts work. */
export default async function WizardCheckStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, answered } = await loadWizard(params);
  const query = await searchParams;
  const missing = new Set<WizardStepId>(wizard.missing);
  const notGiven = <span className="text-muted-foreground">Not given</span>;
  const rows: { step: WizardStepId; label: string; answer: React.ReactNode }[] = [
    { step: "artist", label: "Artist", answer: `${wizard.artistName}${wizard.newArtistName ? " (new)" : ""}${wizard.genre ? `: ${wizard.genre}` : ""}` },
    { step: "photos", label: "Photos for the Site", answer: wizard.photos.length ? <PhotoThumbs base={base} wizardId={wizard.id} photos={wizard.photos} /> : notGiven },
    { step: "purpose", label: "What the Site is for", answer: SITE_PURPOSES.find((p) => p.id === wizard.purpose)?.label ?? notGiven },
    {
      step: "features",
      label: "Features",
      answer: wizard.featuresChosen ? SITE_FEATURES.filter((f) => wizard.features.includes(f.id)).map((f) => f.label).join(", ") : notGiven,
    },
    { step: "brief", label: "Your brief", answer: wizard.brief ? <span className="whitespace-pre-line">{wizard.brief}</span> : notGiven },
  ];
  return (
    <WizardFrame base={base} wizardId={wizard.id} step="check" answered={answered} intro="Check your answers before the designer starts. You can change any of them.">
      {wizard.checkedAt && query.confirmed ? (
        <Notice className="mb-6">Your answers are saved. The designer's three designs for them arrive with the next stage of the New Site wizard.</Notice>
      ) : null}
      <dl className="grid gap-0 divide-y border-y">
        {rows.map((row) => (
          <div key={row.step} className="grid gap-2 py-4 sm:grid-cols-[12rem_1fr_auto]">
            <dt className="font-medium">
              {row.label}
              {missing.has(row.step) ? <span className="block text-sm font-normal text-destructive">Needs an answer</span> : null}
            </dt>
            <dd>{row.answer}</dd>
            <dd>
              <Link href={stepHref(base, wizard.id, row.step)} className="underline underline-offset-4">
                Change<span className="sr-only">{` ${row.label.toLowerCase()}`}</span>
              </Link>
            </dd>
          </div>
        ))}
      </dl>
      <form method="post" action={`${base}/new-site/${wizard.id}/check/save`} className="mt-6">
        <Button type="submit">Confirm and continue</Button>
      </form>
    </WizardFrame>
  );
}
