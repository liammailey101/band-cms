import { FIELD_GROUP, Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import type { ShownProblem } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { ARTIST_NAME_MAX_LENGTH, GENRE_MAX_LENGTH } from "@/wizard/site-wizards";

/** Step 1's form: which Artist (a new one for owners), and the kind of music. */
export function ArtistStepForm({
  action,
  artists,
  isOwner,
  chosen,
  newArtistName,
  genre,
  problems,
}: {
  action: string;
  artists: { id: string; name: string }[];
  isOwner: boolean;
  chosen: string;
  newArtistName: string;
  genre: string;
  problems: ShownProblem[];
}) {
  const artistError = problems.find((p) => p.field === "artist")?.message;
  const selected = chosen || (newArtistName ? "new" : artists.length === 1 && !isOwner ? artists[0].id : "");
  return (
    <FormChecks idPrefix="wizard" problems={problems}>
      <form method="post" action={action} noValidate className="grid gap-6">
        <fieldset id="wizard-artist" tabIndex={-1} data-invalid={artistError ? "" : undefined} className={FIELD_GROUP} aria-describedby={artistError ? "wizard-artist-error" : undefined}>
          <legend className="mb-1 text-sm font-medium">Which Artist is the Site for?</legend>
          {artistError ? (
            <p id="wizard-artist-error" className="text-sm font-medium text-destructive">
              {artistError}
            </p>
          ) : null}
          {artists.map((artist) => (
            <div key={artist.id} className="flex items-center gap-2">
              <input type="radio" id={`wizard-artist-${artist.id}`} name="artist" value={artist.id} defaultChecked={selected === artist.id} className="size-4 accent-primary" />
              <label htmlFor={`wizard-artist-${artist.id}`}>{artist.name}</label>
            </div>
          ))}
          {isOwner ? (
            <div className="flex items-center gap-2">
              <input type="radio" id="wizard-artist-new" name="artist" value="new" defaultChecked={selected === "new"} className="size-4 accent-primary" />
              <label htmlFor="wizard-artist-new">A new Artist</label>
            </div>
          ) : null}
        </fieldset>
        {isOwner ? (
          <Field
            id="wizard-newArtistName"
            name="newArtistName"
            label="New Artist's name (if it's a new Artist)"
            hint="The Artist is added to the Workspace only when the Site is built."
            defaultValue={newArtistName}
            maxLength={ARTIST_NAME_MAX_LENGTH}
            error={problems.find((p) => p.field === "newArtistName")?.message}
            summarised
          />
        ) : null}
        <Field
          id="wizard-genre"
          name="genre"
          label="What kind of music do they play? (optional)"
          hint="In your own words, such as “Derry punk, since 1975” or “wedding and party covers band”."
          defaultValue={genre}
          maxLength={GENRE_MAX_LENGTH}
          error={problems.find((p) => p.field === "genre")?.message}
          summarised
        />
        <Button type="submit" className="justify-self-start">
          Save and continue to photos
        </Button>
      </form>
    </FormChecks>
  );
}
