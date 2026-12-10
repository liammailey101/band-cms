import { FieldNotes } from "./settings-fields";

type ImageOption = { id: string; title: string; thumbnail: string | null; needsAltText: boolean };

type Props = {
  id: string;
  name: string;
  legend: string;
  hint: string;
  options: ImageOption[];
  chosen: string[];
  error?: string;
};

/**
 * Several images ticked from the media library, posted as repeated `name`
 * fields in the order chosen ones were saved, then newly ticked ones. When
 * refused, the first box gets focus and the reason is read out.
 */
export function ImageChecklist({ id, name, legend, hint, options, chosen, error }: Props) {
  const order = new Map(chosen.map((value, i) => [value, i]));
  const sorted = [...options].sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  const describedBy = [`${id}-hint`, error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return (
    <fieldset className="grid gap-2" aria-describedby={describedBy}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <FieldNotes id={id} hint={hint} error={error} />
      {sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">The media library has no images yet.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
          {sorted.map((option, i) => (
            <li key={option.id}>
              <label className="grid cursor-pointer gap-1 rounded-md border p-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent">
                {option.thumbnail ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={option.thumbnail} alt="" className="aspect-square w-full rounded object-cover" loading="lazy" />
                ) : null}
                <span className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    name={name}
                    value={option.id}
                    defaultChecked={order.has(option.id)}
                    className="mt-0.5 size-4 accent-primary"
                    id={i === 0 ? id : undefined}
                    aria-invalid={error && i === 0 ? true : undefined}
                    aria-describedby={error && i === 0 ? `${id}-error` : undefined}
                    autoFocus={!!error && i === 0}
                  />
                  <span>
                    {option.title}
                    {option.needsAltText ? <span className="block text-destructive">Needs alt text</span> : null}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
