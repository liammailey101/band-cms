import { z } from "zod";
import { defineComponent } from "./definition";
import { focusStyle, type MediaLookup } from "./media";

const imageSchema = z.object({
  image: z.union([z.uuid(), z.literal("")]),
  caption: z.string().trim().max(500),
  width: z.enum(["content", "wide", "full"]),
});

type ImageProps = z.infer<typeof imageSchema>;

/** Roughly how wide the image shows at each width setting, so the browser fetches a fitting copy. */
const SIZES = { content: "(min-width: 70ch) 70ch, 100vw", wide: "(min-width: 1200px) 1200px, 100vw", full: "100vw" } as const;

/** The Image Component: one picture from the Artist's media library, with an optional caption. */
export function Image({ image, caption, width, media }: ImageProps & { media: MediaLookup }) {
  const found = media(image);
  if (!found || found.kind !== "image") return null;
  return (
    <figure className={`c-image c-image--${width}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={found.src}
        style={focusStyle(found)}
        srcSet={found.srcSet}
        sizes={SIZES[width]}
        alt={found.alt ?? found.title}
        width={found.width ?? undefined}
        height={found.height ?? undefined}
        loading="lazy"
        decoding="async"
      />
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

export const imageComponent = defineComponent<ImageProps>({
  type: "image",
  name: "Image",
  description: "A picture from the media library, with an optional caption.",
  schema: imageSchema,
  defaults: { image: "", caption: "", width: "content" },
  fields: [
    { name: "image", label: "Image", kind: "media", accept: "image", hint: "Its alt text comes from the media library." },
    { name: "caption", label: "Caption", kind: "text", hint: "Optional. Shown under the image." },
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "content", label: "Text width" },
        { value: "wide", label: "Wide" },
        { value: "full", label: "Full width of the window" },
      ],
    },
  ],
  classNames: [
    { selector: ".c-image", description: "The figure holding the image and caption" },
    { selector: ".c-image--content, .c-image--wide, .c-image--full", description: "Its width setting" },
    { selector: ".c-image img", description: "The image itself" },
    { selector: ".c-image figcaption", description: "The caption" },
  ],
  css: `.c-image {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-image--wide {
  max-width: var(--bc-content-width);
}
.c-image--full {
  max-width: none;
  padding-inline: 0;
}
.c-image img {
  width: 100%;
  height: auto;
  border-radius: var(--bc-radius);
}
.c-image--full img {
  border-radius: 0;
}
.c-image figcaption {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}`,
  render: Image,
});
