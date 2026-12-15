/** Shown on the photos step and Check your answers: the photos for the Site so far. */
import { Button } from "../ui/button";

export function PhotoThumbs({ base, wizardId, photos, remove }: { base: string; wizardId: string; photos: { id: string; filename: string }[]; remove?: boolean }) {
  if (!photos.length) return null;
  return (
    <ul className="flex flex-wrap gap-4">
      {photos.map((photo) => (
        <li key={photo.id} className="grid w-32 gap-2">
          {/* No alt text is asked for yet (it is, in the media library, once the Site is built): the thumbnail is decorative and the file name is shown as text. */}
          <img src={`${base}/new-site/${wizardId}/photos/${photo.id}`} alt="" className="aspect-square w-32 rounded-md object-cover" />
          <span className="truncate text-sm" title={photo.filename}>
            {photo.filename}
          </span>
          {remove ? (
            <form method="post" action={`${base}/new-site/${wizardId}/photos/${photo.id}/remove`}>
              <Button type="submit" variant="link" size="sm" className="justify-self-start px-0">
                Remove<span className="sr-only">{` ${photo.filename}`}</span>
              </Button>
            </form>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
