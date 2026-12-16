import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { Button } from "@/admin/ui/button";
import { PhotoThumbs } from "@/admin/wizard/photo-thumbs";
import { WizardFrame, stepHref } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { SITE_FEATURES, SITE_PURPOSES } from "@/wizard/site-features";
import { getDb } from "@/db/client";
import { questionsFor, YOU_CHOOSE } from "@/wizard/design-questions";
import { wizardInspiration } from "@/wizard/inspiration";
import { tagWords } from "@/wizard/inspiration-tags";
import type { WizardStepId } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("check", searchParams);

/** Check your answers (GOV.UK pattern): every answer with a Change link, before the AI site creator starts work. */
export default async function WizardCheckStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, staff } = await loadWizard(params);
  const asked = await questionsFor(getDb(), staff, wizard.id);
  const query = await searchParams;
  const missing = new Set<WizardStepId>(wizard.missing);
  const notGiven = <span className="text-muted-foreground">Not given</span>;
  const { images, links } = await wizardInspiration(getDb(), wizard.id);
  /** "poster.jpg: The torn paper: take colours, mood". */
  const describeInspiration = (name: string, note: string, tags: Parameters<typeof tagWords>[0]) => [name, note, tags.length ? `take ${tagWords(tags).toLowerCase()}` : ""].filter(Boolean).join(": ");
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
    {
      step: "images",
      label: "Images you like",
      answer: images.length ? (
        <ul className="grid gap-1">
          {images.map((image) => (
            <li key={image.id}>{describeInspiration(image.filename, image.note, image.tags)}</li>
          ))}
        </ul>
      ) : (
        notGiven
      ),
    },
    {
      step: "links",
      label: "Sites you like",
      answer: links.length ? (
        <ul className="grid gap-1">
          {links.map((link) => (
            <li key={link.id} className="break-all">
              {describeInspiration(link.url, link.note, link.tags)}
              {link.ownSite ? " (our own site: match its look)" : ""}
              {link.status === "waiting" ? " (waiting for screenshots)" : link.status === "left-out" ? " (left out)" : ""}
            </li>
          ))}
        </ul>
      ) : (
        notGiven
      ),
    },
    {
      step: "questions",
      label: "Design questions",
      answer: asked.ownSite ? (
        "None: the new Site matches your own site"
      ) : asked.questions ? (
        <ul className="grid gap-1">
          {asked.questions.map((question) => {
            const chosen = asked.answers[question.id] ?? YOU_CHOOSE;
            return <li key={question.id}>{`${question.question} ${(chosen !== YOU_CHOOSE && question.answers[chosen]?.label) || "Not sure, you choose"}`}</li>;
          })}
        </ul>
      ) : (
        <span className="text-muted-foreground">Not asked: the AI site creator chooses</span>
      ),
    },
  ];
  return (
    <WizardFrame base={base} wizard={wizard} step="check" intro="Check your answers before the AI site creator starts. You can change any of them.">
      {wizard.checkedAt && query.confirmed ? (
        <Notice className="mb-6">Your answers are saved. The AI site creator's three designs for them arrive with the next stage of the New Site wizard.</Notice>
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
