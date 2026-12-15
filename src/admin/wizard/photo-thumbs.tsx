/** Shown on the photos step and Check your answers: the photos for the Site so far. */
export function PhotoThumbs({ base, wizardId, photos, remove }: { base: string; wizardId: string; photos: { id: string; filename: string }[]; remove?: boolean }) {
  if (!photos.length) return null;
  return (
    <ul className="flex flex-wrap gap-4">
      {photos.map((photo) => (
        <li key={photo.id} className="grid w-32 gap-2">
          {/* Photos have no alt text yet (that comes in the media library once the Site is built): the file name stands in. */}
          <img src={`${base}/new-site/${wizardId}/photos/${photo.id}`} alt={photo.filename} className="aspect-square w-32 rounded-md object-cover" />
          {remove ? (
            <form method="post" action={`${base}/new-site/${wizardId}/photos/${photo.id}/remove`}>
              <button type="submit" className="text-sm underline underline-offset-4">
                Remove<span className="sr-only">{` ${photo.filename}`}</span>
              </button>
            </form>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
