import { field } from "@/admin/request-context";
import type { WizardArtist } from "@/wizard/site-wizards";

/** Step 1's answer from its form: "new" with a name for a new Artist (or a name typed with nothing chosen), else the chosen Artist. */
export function artistAnswer(form: FormData): WizardArtist {
  const chosen = field(form, "artist");
  const newArtistName = field(form, "newArtistName");
  const genre = field(form, "genre");
  if (chosen === "new" || (!chosen && newArtistName.trim())) return { newArtistName, genre };
  return { artistId: chosen, genre };
}

export type WizardRouteContext = { params: Promise<{ workspace: string; wizard: string }> };
