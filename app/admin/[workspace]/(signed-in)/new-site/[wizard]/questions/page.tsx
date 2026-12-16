import Link from "next/link";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import {
  loadWizard,
  wizardMetadata,
  type WizardPageProps,
} from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import type { QuestionPicture } from "@/db/schema";
import { fontCssOrigin, fontStack } from "@/themes/fonts";
import { questionsFor, YOU_CHOOSE } from "@/wizard/design-questions";
import { CORE_TOPICS } from "@/wizard/question-topics";

export const generateMetadata = ({
  searchParams,
}: Pick<WizardPageProps, "searchParams">) =>
  wizardMetadata("questions", searchParams);

/** An answer's picture: a palette's swatches, or the band's name in the font. The label says the same in words, so it is hidden from screen readers. */
function AnswerPicture({
  picture,
  name,
}: {
  picture: QuestionPicture | null;
  name: string;
}) {
  if (!picture) return null;
  if (picture.kind === "palette")
    return (
      <span
        aria-hidden="true"
        className="flex overflow-hidden rounded-md border"
      >
        {picture.colours.map((colour, i) => (
          <span key={i} className="h-8 w-10" style={{ background: colour }} />
        ))}
      </span>
    );
  return (
    <span
      aria-hidden="true"
      className="block truncate text-2xl leading-tight"
      style={{ fontFamily: fontStack(picture.font) }}
    >
      {name}
    </span>
  );
}

/**
 * Design questions: the core topics the brief leaves open and up to three of
 * the AI site creator's own, each answer a radio with a text label and a
 * picture, always with "Not sure, you choose". None when matching the Artist's own site.
 */
export default async function WizardQuestionsStep({
  params,
  searchParams,
}: WizardPageProps) {
  const { wizard, base, staff } = await loadWizard(params);
  const problems = problemsFromQuery(await searchParams);
  const asked = await questionsFor(getDb(), staff, wizard.id);
  const stepPath = `${base}/new-site/${wizard.id}`;
  const name = wizard.artistName || "The band";
  const fonts = [
    ...new Set(
      (asked.questions ?? []).flatMap((q) =>
        q.answers.flatMap((a) =>
          a.picture?.kind === "type" ? [a.picture.font] : [],
        ),
      ),
    ),
  ];

  if (asked.ownSite)
    return (
      <WizardFrame base={base} wizard={wizard} step="questions">
        <div className="grid gap-6">
          <Notice>
            You marked one of the sites as your own, so the new Site will match
            its look. There are no design questions to answer.
          </Notice>
          <Button asChild className="justify-self-start">
            <Link href={`${stepPath}/check`}>
              Continue to check your answers
            </Link>
          </Button>
        </div>
      </WizardFrame>
    );

  return (
    <WizardFrame
      base={base}
      wizard={wizard}
      step="questions"
      intro="A few quick questions about the look, written for your brief. Answer what you have a feeling for; for anything else, leave “Not sure, you choose”. Optional."
    >
      {fonts.length ? (
        <link
          rel="stylesheet"
          href={`${fontCssOrigin()}/css?family=${fonts.map((id) => `${id}:400`).join("|")}&display=swap`}
          precedence="default"
        />
      ) : null}
      <FormChecks idPrefix="wizard" problems={problems}>
        <div className="grid gap-6">
          {asked.questions === null ? (
            <div className="grid gap-4">
              <p>
                The AI site creator reads your answers so far and asks only what
                it needs. It takes a few seconds.
              </p>
              <div className="flex flex-wrap items-center gap-4">
                <form method="post" action={`${stepPath}/questions/ask`}>
                  <Button type="submit">Get my design questions</Button>
                </form>
                <Link
                  href={`${stepPath}/check`}
                  className="underline underline-offset-4"
                >
                  Skip, let the AI site creator choose
                </Link>
              </div>
            </div>
          ) : (
            <>
              {asked.stale ? (
                <div className="grid gap-3 rounded-md border p-4">
                  <p>
                    You&apos;ve changed your answers since these questions were
                    asked.
                  </p>
                  {asked.runsLeft > 0 ? (
                    <form method="post" action={`${stepPath}/questions/ask`}>
                      <Button type="submit" variant="secondary" size="sm">
                        Ask again from my new answers
                      </Button>
                    </form>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      They&apos;ve been asked as many times as they can be for
                      this New Site. Answer these, or leave them for the AI site
                      creator to choose.
                    </p>
                  )}
                </div>
              ) : null}
              {asked.skipped.length ? (
                <p className="text-sm text-muted-foreground">{`Your brief already covers: ${CORE_TOPICS.filter(
                  (t) => asked.skipped.includes(t.id),
                )
                  .map((t) => t.label.toLowerCase())
                  .join(", ")}.`}</p>
              ) : null}
              <form
                method="post"
                action={`${stepPath}/questions/save`}
                noValidate
                className="grid gap-8"
              >
                {asked.questions.map((question) => {
                  const chosen = asked.answers[question.id] ?? YOU_CHOOSE;
                  const error = problems.find(
                    (p) => p.field === question.id,
                  )?.message;
                  return (
                    <fieldset
                      key={question.id}
                      id={`wizard-${question.id}`}
                      tabIndex={-1}
                      data-invalid={error ? "" : undefined}
                      aria-describedby={
                        error ? `wizard-${question.id}-error` : undefined
                      }
                      className={FIELD_GROUP}
                    >
                      <legend className="mb-2 font-medium">
                        {question.question}
                      </legend>
                      {error ? (
                        <p
                          id={`wizard-${question.id}-error`}
                          className="text-sm font-medium text-destructive"
                        >
                          {error}
                        </p>
                      ) : null}
                      <div className="grid gap-2 sm:grid-cols-2">
                        {question.answers.map((answer, i) => (
                          <label
                            key={i}
                            className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary"
                          >
                            <input
                              type="radio"
                              name={question.id}
                              value={String(i)}
                              defaultChecked={chosen === i}
                              className="mt-1 size-4 shrink-0 accent-primary"
                            />
                            <span className="grid min-w-0 gap-2">
                              <span>{answer.label}</span>
                              <AnswerPicture
                                picture={answer.picture}
                                name={name}
                              />
                            </span>
                          </label>
                        ))}
                        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-dashed p-3 has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary">
                          <input
                            type="radio"
                            name={question.id}
                            value={YOU_CHOOSE}
                            defaultChecked={chosen === YOU_CHOOSE}
                            className="mt-1 size-4 shrink-0 accent-primary"
                          />
                          <span>Not sure, you choose</span>
                        </label>
                      </div>
                    </fieldset>
                  );
                })}
                <Button type="submit" className="h-auto min-h-9 justify-self-start py-2 whitespace-normal">
                  Save and continue to check your answers
                </Button>
              </form>
            </>
          )}
        </div>
      </FormChecks>
    </WizardFrame>
  );
}
