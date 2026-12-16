import type { ShownProblem } from "../forms/problems";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { ASK_ANSWER_MAX } from "@/ai/creator-asks";
import { FIELD_GROUP } from "./field";
import { FormChecks } from "./form-checks";

/** The problems of a refused answer, and which ask they belong to (from the address). */
export type AskProblems = { askId: string; problems: ShownProblem[] } | null;

/** A Creator ask as the screens show it (src/ai/creator-asks.ts). */
export type ShownAsk = { id: string; number: number; kind: "question" | "file"; text: string; choices: string[]; open: boolean; answer: string | null; skipped: boolean };

/**
 * The creator's asks (#300): each open one with its own form (pick or type an
 * answer, or send a photo) and "Skip, you choose"; answered ones say how.
 * `refused` is the refusal of the ask named in the address, if any: summarised
 * above its form, like every admin form's problems.
 */
export function CreatorAsks({ asks, action, refused, headingLevel = 4 }: { asks: ShownAsk[]; action: (askId: string) => string; refused: AskProblems; headingLevel?: 3 | 4 }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <ol className="grid gap-3">
      {asks.map((ask) => {
        const id = `ask-${ask.id}`;
        const shown = refused?.askId === ask.id ? refused.problems : [];
        const problem = shown[0] ? { field: shown[0].field || null, message: shown[0].message } : null;
        const isFile = ask.kind === "file";
        const describedBy = (...ids: (string | null)[]) => ids.filter(Boolean).join(" ");
        return (
          <li key={ask.id} id={id} tabIndex={-1} className="grid gap-2 rounded-md border border-primary/40 bg-accent/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Heading className="text-sm font-semibold">{isFile ? `Photo wanted (ask ${ask.number})` : `Question ${ask.number}`}</Heading>
              {ask.open ? <Badge variant="warning">Waiting on you</Badge> : <Badge variant="muted">{ask.skipped ? "Skipped" : "Answered"}</Badge>}
            </div>
            <p id={`${id}-text`} className="whitespace-pre-line text-sm">
              {ask.text}
            </p>
            {!ask.open ? (
              <p className="text-sm text-muted-foreground">{ask.skipped ? "You left it to the creator." : isFile ? "You sent a photo." : `You said: ${ask.answer}`}</p>
            ) : (
              <FormChecks idPrefix={id} problems={shown}>
              <form method="post" action={action(ask.id)} encType={isFile ? "multipart/form-data" : undefined} noValidate className="grid gap-3">
                {isFile ? (
                  <div className={FIELD_GROUP} data-invalid={problem?.field ? "" : undefined}>
                    <Label htmlFor={`${id}-file`}>Photo</Label>
                    {problem?.field ? (
                      <p id={`${id}-error`} className="text-sm font-medium text-destructive">
                        {problem.message}
                      </p>
                    ) : null}
                    <Input
                      id={`${id}-file`}
                      name="file"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      aria-invalid={problem?.field ? true : undefined}
                      aria-describedby={describedBy(`${id}-text`, problem?.field ? `${id}-error` : null)}
                    />
                  </div>
                ) : ask.choices.length > 0 ? (
                  <fieldset
                    id={`${id}-answer`}
                    tabIndex={-1}
                    className={FIELD_GROUP}
                    data-invalid={problem?.field ? "" : undefined}
                    aria-describedby={describedBy(`${id}-text`, problem?.field ? `${id}-error` : null)}
                  >
                    <legend className="mb-1 text-sm font-medium">Your answer</legend>
                    {problem?.field ? (
                      <p id={`${id}-error`} className="text-sm font-medium text-destructive">
                        {problem.message}
                      </p>
                    ) : null}
                    {ask.choices.map((choice, i) => (
                      <div key={choice} className="flex items-center gap-2">
                        <input type="radio" id={`${id}-choice-${i}`} name="answer" value={choice} aria-invalid={problem?.field ? true : undefined} className="size-4 accent-primary" />
                        <Label htmlFor={`${id}-choice-${i}`}>{choice}</Label>
                      </div>
                    ))}
                    <Label htmlFor={`${id}-typed`} className="mt-2">
                      Or say it in your own words
                    </Label>
                    <Input id={`${id}-typed`} name="typed" maxLength={ASK_ANSWER_MAX} aria-invalid={problem?.field ? true : undefined} />
                  </fieldset>
                ) : (
                  <div className={FIELD_GROUP} data-invalid={problem?.field ? "" : undefined}>
                    <Label htmlFor={`${id}-answer`}>Your answer</Label>
                    {problem?.field ? (
                      <p id={`${id}-error`} className="text-sm font-medium text-destructive">
                        {problem.message}
                      </p>
                    ) : null}
                    <Textarea
                      id={`${id}-answer`}
                      name="answer"
                      rows={2}
                      maxLength={ASK_ANSWER_MAX}
                      aria-invalid={problem?.field ? true : undefined}
                      aria-describedby={describedBy(`${id}-text`, problem?.field ? `${id}-error` : null)}
                    />
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" name="do" value={isFile ? "file" : "answer"}>
                    {isFile ? "Send the photo" : "Send answer"}
                  </Button>
                  <Button type="submit" name="do" value="skip" variant="secondary">
                    Skip, you choose
                  </Button>
                </div>
              </form>
              </FormChecks>
            )}
          </li>
        );
      })}
    </ol>
  );
}
