import { mergeAttributes, Node } from "@tiptap/react";

/**
 * A photo from the Artist's media library in rich text, saved as ![](media:<id>). `src` and `alt`
 * are only its preview in the editor (filled in once the media library answers); the Site shows
 * the photo with its alt text and caption as they are in the library at the time.
 */
export const RichTextPhoto = Node.create({
  name: "mediaImage",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      media: { default: null, parseHTML: (element) => element.getAttribute("data-media"), renderHTML: (attrs) => ({ "data-media": attrs.media }) },
      src: { default: null, rendered: false },
      alt: { default: "", rendered: false },
    };
  },
  // Only photos placed by the editor itself: an image pasted from elsewhere isn't in the library, so it is dropped.
  parseHTML() {
    return [{ tag: "figure[data-media]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    const src = node.attrs.src as string | null;
    return [
      "figure",
      mergeAttributes(HTMLAttributes, { class: "rich-text-photo" }),
      src ? ["img", { src, alt: node.attrs.alt || "Photo from the media library, with no alt text yet" }] : ["span", { class: "rich-text-photo__waiting" }, "Photo"],
    ];
  },
});
