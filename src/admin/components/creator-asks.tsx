import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { FIELD_GROUP } from "./field";

/** A Creator ask as the screens show it (src/ai/creator-asks.ts). */
export type ShownAsk = { id: string; number: number; kind: "question" | "file"; text: string; choices: string[]; open: boolean; answer: string | null; skipped: boolean };

/**
 * The creator's asks (#300): each open one with its own form (pick or type an
 * answer, or send a photo) and "Skip, you choose"; answered ones say how.
 * `error` is the refusal of the ask named in the address, if any.
 */
export function CreatorAsks({ asks, action, error, headingLevel = 4 }: { asks: ShownAsk[]; action: (askId: string) => string; error: { askId: string; field: string | null; message: string } | null; headingLevel?: 3 | 4 }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <ol className="grid gap-3">
      {asks.map((ask) => {
        const id = `ask-${ask.id}`;
        const problem = error?.askId === ask.id ? error : null;
        return (
          <li key={ask.id} id={id} tabIndex={-1} className="grid gap-2 rounded-md border border-primary/40 bg-accent/40 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Heading className="text-sm font-semibold">{ask.kind === "file" ? "The creator asks for a photo" : "The creator asks"}</Heading>
              {ask.open ? <Badge variant="warning">Waiting on you</Badge> : <Badge variant="muted">{ask.skipped ? "Skipped" : "Answered"}</Badge>}
            </div>
            <p id={`${id}-text`} className="whitespace-pre-line text-sm">
              {ask.text}
            </p>
            {!ask.open ? (
              <p className="text-sm text-muted-foreground">{ask.skipped ? "You left it to the creator." : ask.kind === "file" ? "You sent a photo." : `You said: ${ask.answer}`}</p>
            ) : (
              <form method="post" action={action(ask.id)} encType={ask.kind === "file" ? "multipart/form-data" : undefined} noValidate className="grid gap-3">
                {problem && !problem.field ? (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {problem.message}
                  </p>
                ) : null}
                {ask.kind === "file" ? (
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
                      aria-describedby={[`${id}-text`, problem?.field ? `${id}-error` : null].filter(Boolean).join(" ")}
                    />
                  </div>
                ) : ask.choices.length > 0 ? (
                  <fieldset className={FIELD_GROUP} data-invalid={problem?.field ? "" : undefined} aria-describedby={problem?.field ? `${id}-error` : undefined}>
                    <legend className="mb-1 text-sm font-medium">Your answer</legend>
                    {problem?.field ? (
                      <p id={`${id}-error`} className="text-sm font-medium text-destructive">
                        {problem.message}
                      </p>
                    ) : null}
                    {ask.choices.map((choice, i) => (
                      <div key={choice} className="flex items-center gap-2">
                        <input type="radio" id={`${id}-choice-${i}`} name="answer" value={choice} className="size-4 accent-primary" />
                        <Label htmlFor={`${id}-choice-${i}`}>{choice}</Label>
                      </div>
                    ))}
                    <Label htmlFor={`${id}-typed`} className="mt-2">
                      Or say it in your own words
                    </Label>
                    <Input id={`${id}-typed`} name="typed" maxLength={500} />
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
                      maxLength={500}
                      aria-invalid={problem?.field ? true : undefined}
                      aria-describedby={problem?.field ? `${id}-error` : undefined}
                    />
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" name="do" value={ask.kind === "file" ? "file" : "answer"}>
                    {ask.kind === "file" ? "Send the photo" : "Send answer"}
                  </Button>
                  <Button type="submit" name="do" value="skip" variant="secondary">
                    Skip, you choose
                  </Button>
                </div>
              </form>
            )}
          </li>
        );
      })}
    </ol>
  );
}
