import type { NewsDraftInput } from "@/content/news";

/** The post form's fields, as saveNewsDraft takes them. */
export function draftInput(field: (name: string) => string): NewsDraftInput {
  return {
    title: field("title"),
    slug: field("slug"),
    summary: field("summary"),
    body: field("body"),
    coverImage: field("coverImage"),
    tags: field("tags"),
    author: field("author"),
  };
}
