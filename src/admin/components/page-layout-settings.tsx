import type { PageLayouts } from "@/wireframes/page-layouts";
import { Button } from "../ui/button";
import { FIELD_GROUP } from "./field";
import { Notice } from "./notice";

/**
 * Try another layout (#299), in a Page's settings: switch the Page to another
 * Page wireframe of its kind (free, into the Draft), undo the last switch,
 * or ask the AI site creator to Match the look (one AI step).
 */
export function PageLayoutSettings({
  action,
  layouts,
  error,
  done,
}: {
  /** The Page's address in the admin; the forms post to its layouts/... routes. */
  action: string;
  layouts: PageLayouts;
  error: string | null;
  done?: "changed" | "undone";
}) {
  const { current, others, undo } = layouts;
  return (
    <section aria-labelledby="layout-title" className="grid gap-3 border-t pt-4">
      <h4 id="layout-title" tabIndex={-1} className="font-heading text-sm font-semibold">
        Layout
      </h4>
      {done ? <Notice>{done === "changed" ? "Layout changed in the Draft. Preview it, then publish when you're happy." : "Previous layout put back in the Draft."}</Notice> : null}
      <p className="text-sm text-muted-foreground">
        {current ? (
          <>
            This Page uses the <span className="font-medium text-foreground">{current.name}</span> layout.
          </>
        ) : (
          "Try one of the ready-made layouts for this kind of Page."
        )}
      </p>
      <form method="post" action={`${action}/layouts/try`} noValidate className="grid gap-3">
        <fieldset
          id="page-wireframe"
          tabIndex={-1}
          data-invalid={error ? "" : undefined}
          className={FIELD_GROUP}
          aria-describedby={error ? "page-wireframe-error page-wireframe-hint" : "page-wireframe-hint"}
        >
          <legend className="mb-1 text-sm font-medium">Try another layout</legend>
          <p id="page-wireframe-hint" className="text-sm text-muted-foreground">
            Free. It replaces this Page&apos;s Components in the Draft; its address, title and Content stay, styled by the Site&apos;s look as it is.
          </p>
          {error ? (
            <p id="page-wireframe-error" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          {others.map((wireframe) => (
            <div key={wireframe.id} className="flex items-start gap-2">
              <input
                type="radio"
                id={`page-wireframe-${wireframe.id}`}
                name="wireframe"
                value={wireframe.id}
                aria-describedby={`page-wireframe-${wireframe.id}-hint`}
                className="mt-1 size-4 accent-primary"
              />
              <div>
                <label htmlFor={`page-wireframe-${wireframe.id}`} className="text-sm font-medium">
                  {wireframe.name}
                </label>
                <p id={`page-wireframe-${wireframe.id}-hint`} className="text-sm text-muted-foreground">
                  {wireframe.description}
                </p>
              </div>
            </div>
          ))}
        </fieldset>
        <Button type="submit" variant="secondary" className="justify-self-start">
          Try this layout
        </Button>
      </form>
      {undo ? (
        <form method="post" action={`${action}/layouts/undo`}>
          <Button type="submit" variant="secondary">
            {undo.name ? `Undo: back to ${undo.name}` : "Undo the layout change"}
          </Button>
        </form>
      ) : null}
      {undo && current ? (
        <form method="post" action={`${action}/layouts/match`} className="grid gap-2">
          <p id="match-look-hint" className="text-sm text-muted-foreground">
            If the new layout looks plain next to the rest of the Site, the AI site creator can restyle it. This uses one AI step and checks the design again.
          </p>
          <Button type="submit" className="justify-self-start" aria-describedby="match-look-hint">
            Match the look
          </Button>
        </form>
      ) : null}
    </section>
  );
}
