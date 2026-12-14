import { randomUUID } from "node:crypto";
import { z } from "zod";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { gigName } from "../content/gig-names";
import { pastGigs } from "../content/gigs-public";
import { fillUrlPattern } from "../content/url-pattern";
import { FAN_STORY_LIMITS, FAN_STORY_PROBLEMS, approvedFanStories, photoFieldNames, type FanStoryPhoto, type FanStoryProblem, type SiteFanStory } from "../fans/fan-stories";
import { defineComponent } from "./definition";
import { FocusOnLoad } from "./focus-on-load";
import { Pager, pageWindow, type PagedData } from "./paging";
import { isSamplePicture, SAMPLE_PICTURE_SRC } from "./media";
import { linkTarget } from "./site-links";
import { SAMPLE_PARAGRAPHS, samplePictureId } from "../content/example-item";

/**
 * Fan stories: the Artist's approved Fan stories, newest first and paged,
 * each with its photos and the Gig it is about. Optionally a form where
 * signed-in Fans send their own; it waits for Staff Approval before showing.
 * Previews with no stories show Sample content (CONTEXT.md) instead.
 */

/** Made-up stories for previews: never stored, never shown live. */
function sampleStories(now: Date): ListedStory[] {
  const day = (n: number) => isoSiteDate(new Date(now.getTime() - n * 86_400_000));
  return [
    {
      id: "sample-story-1",
      authorName: "Sample fan",
      title: "Sample story: lorem ipsum dolor sit amet",
      body: SAMPLE_PARAGRAPHS.slice(0, 2).join("\n\n"),
      approvedOn: day(3),
      gig: { name: "Sample gig", href: null },
      photos: [{ id: samplePictureId(0), width: 1280, height: 853, variants: [1280], altText: "Sample photo" }],
    },
    { id: "sample-story-2", authorName: "Another sample fan", title: "Another sample story", body: SAMPLE_PARAGRAPHS[2]!, approvedOn: day(10), gig: null, photos: [] },
  ];
}

/** Where a Site serves a Fan story photo's resized copies. */
export function fanStoryPhotoUrl(photoId: string, width: number) {
  return `/_fans/stories/${photoId}/w${width}.webp`;
}

const schema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.enum(["5", "10", "20"]),
  showForm: z.boolean(),
  signInPage: z
    .string()
    .trim()
    .refine((text) => text.startsWith("/") && !text.startsWith("//") && linkTarget(text) !== null && !text.includes("#"), "Use the address of the Fan club Page on this Site, such as /fan-club."),
});
type Props = z.infer<typeof schema>;

type ListedStory = Omit<SiteFanStory, "approvedAt" | "gig"> & { approvedOn: string; gig: { name: string; href: string | null } | null };
type Form = { gigs: { id: string; label: string }[]; notice: "sent" | FanStoryProblem | null; photo: number | null } | null;
type Data = PagedData & { stories: ListedStory[]; total: number; basePath: string; form: Form };

const PROBLEMS: Record<FanStoryProblem, { field: string | null; message: string }> = {
  "author-name": { field: "authorName", message: `Enter the name to show with your story, up to ${FAN_STORY_LIMITS.authorName} characters.` },
  title: { field: "title", message: `Give your story a title of up to ${FAN_STORY_LIMITS.title} characters.` },
  body: { field: "body", message: `Write your story, up to ${FAN_STORY_LIMITS.body.toLocaleString("en-GB")} characters.` },
  gig: { field: "gigId", message: "Choose a gig from the list, or none." },
  photo: { field: "photo", message: "Photos must be JPEG, PNG, WebP, GIF or AVIF images of up to 10 MB each." },
  "photo-alt": { field: "alt", message: `Describe each photo you add, in up to ${FAN_STORY_LIMITS.altText} characters, for people who can't see it.` },
  "too-many-photos": { field: null, message: `Add up to ${FAN_STORY_LIMITS.photos} photos.` },
  limit: { field: null, message: "You've sent a lot of stories today. Try again tomorrow." },
};

function Photo({ photo }: { photo: FanStoryPhoto }) {
  if (isSamplePicture(photo.id)) {
    return <img className="c-fan-stories__photo" src={SAMPLE_PICTURE_SRC} width={photo.width} height={photo.height} alt={photo.altText} loading="lazy" decoding="async" />;
  }
  const largest = photo.variants[photo.variants.length - 1];
  return (
    <img
      className="c-fan-stories__photo"
      src={fanStoryPhotoUrl(photo.id, largest)}
      srcSet={photo.variants.map((w) => `${fanStoryPhotoUrl(photo.id, w)} ${w}w`).join(", ")}
      sizes="(min-width: 48rem) 22rem, 100vw"
      width={photo.width}
      height={photo.height}
      alt={photo.altText}
      loading="lazy"
    />
  );
}

function StoryForm({ form, signInPage, basePath, id }: { form: Form; signInPage: string; basePath: string; id: string }) {
  if (!form) {
    return (
      <p className="c-fan-stories__sign-in">
        Fans in the fan club can share their own stories. <a href={signInPage}>Sign in or join the fan club</a>.
      </p>
    );
  }
  const problem = form.notice && form.notice !== "sent" ? PROBLEMS[form.notice] : null;
  const errorId = `${id}-error`;
  // A photo problem points at that photo's file or description box (photo 1 when the slot isn't known).
  const faulty = (name: string) => (problem?.field === "photo" || problem?.field === "alt" ? `${problem.field}${form.photo ?? 1}` : problem?.field) === name;
  const invalid = (field: string) => (faulty(field) ? { "aria-invalid": true, "aria-describedby": errorId } : {});
  const message = problem && form.photo && (problem.field === "photo" || problem.field === "alt") ? `Photo ${form.photo}: ${problem.message}` : problem?.message;
  return (
    // Browser checks stay on here, so a missing field is caught before sending and nothing typed is lost.
    <form method="post" action="/_fans/stories" encType="multipart/form-data" className="c-fan-stories__form">
      <h3 className="c-fan-stories__form-heading">Share your story</h3>
      {form.notice === "sent" ? (
        <FocusOnLoad className="c-fan-stories__notice">Thanks! Your story is waiting for the band&apos;s team to read it, and shows here once they approve it.</FocusOnLoad>
      ) : null}
      {problem ? (
        <FocusOnLoad id={errorId} className="c-fan-stories__error">
          {message}
        </FocusOnLoad>
      ) : null}
      <label htmlFor={`${id}-name`} className="c-fan-stories__label">
        Your name, as shown with the story
      </label>
      <input id={`${id}-name`} className="c-fan-stories__input" name="authorName" autoComplete="name" maxLength={FAN_STORY_LIMITS.authorName} required {...invalid("authorName")} />
      <label htmlFor={`${id}-title`} className="c-fan-stories__label">
        Title
      </label>
      <input id={`${id}-title`} className="c-fan-stories__input" name="title" maxLength={FAN_STORY_LIMITS.title} required {...invalid("title")} />
      <label htmlFor={`${id}-body`} className="c-fan-stories__label">
        Your story
      </label>
      <textarea id={`${id}-body`} className="c-fan-stories__input" name="body" rows={8} maxLength={FAN_STORY_LIMITS.body} required {...invalid("body")} />
      {form.gigs.length > 0 ? (
        <>
          <label htmlFor={`${id}-gig`} className="c-fan-stories__label">
            Which gig is it about? (optional)
          </label>
          <select id={`${id}-gig`} className="c-fan-stories__input" name="gigId" defaultValue="" {...invalid("gigId")}>
            <option value="">None</option>
            {form.gigs.map((gig) => (
              <option key={gig.id} value={gig.id}>
                {gig.label}
              </option>
            ))}
          </select>
        </>
      ) : null}
      {Array.from({ length: FAN_STORY_LIMITS.photos }, (_, i) => (
        <fieldset key={i} className="c-fan-stories__photo-field">
          <legend>Photo {i + 1} (optional)</legend>
          <label htmlFor={`${id}-photo${i + 1}`} className="c-fan-stories__label">
            Choose a photo
          </label>
          <input id={`${id}-photo${i + 1}`} type="file" name={photoFieldNames(i + 1).file} accept="image/jpeg,image/png,image/webp,image/gif,image/avif" {...invalid(`photo${i + 1}`)} />
          <label htmlFor={`${id}-alt${i + 1}`} className="c-fan-stories__label">
            What the photo shows
          </label>
          <input id={`${id}-alt${i + 1}`} className="c-fan-stories__input" name={photoFieldNames(i + 1).alt} maxLength={FAN_STORY_LIMITS.altText} {...invalid(`alt${i + 1}`)} />
        </fieldset>
      ))}
      <input type="hidden" name="returnPath" value={basePath} />
      <button type="submit" className="bc-button c-fan-stories__button">
        Send story
      </button>
    </form>
  );
}

export function FanStories({ heading, showForm, signInPage, data }: Props & { data: Data }) {
  const id = `c-fan-stories-${randomUUID().slice(0, 8)}`;
  const Title = heading ? "h3" : "h2";
  return (
    <section className="c-fan-stories" aria-labelledby={heading ? `${id}-heading` : undefined} aria-label={heading ? undefined : "Fan stories"}>
      {heading ? (
        <h2 id={`${id}-heading`} className="c-fan-stories__heading">
          {heading}
        </h2>
      ) : null}
      {data.stories.length === 0 ? (
        <p className="c-fan-stories__empty">No fan stories yet.</p>
      ) : (
        <ul className="c-fan-stories__list">
          {data.stories.map((story) => (
            <li key={story.id} className="c-fan-stories__story">
              <article>
                <Title className="c-fan-stories__title">{story.title}</Title>
                <p className="c-fan-stories__meta">
                  By {story.authorName}
                  {story.gig ? (
                    <>
                      {" · "}
                      {story.gig.href ? <a href={story.gig.href}>{story.gig.name}</a> : story.gig.name}
                    </>
                  ) : null}
                  {" · "}
                  <time dateTime={story.approvedOn}>{formatSiteDay(story.approvedOn)}</time>
                </p>
                {story.body.split(/\n{2,}/).map((paragraph, i) => (
                  <p key={i} className="c-fan-stories__body">
                    {paragraph}
                  </p>
                ))}
                {story.photos.length > 0 ? (
                  <div className="c-fan-stories__photos">
                    {story.photos.map((photo) => (
                      <Photo key={photo.id} photo={photo} />
                    ))}
                  </div>
                ) : null}
              </article>
            </li>
          ))}
        </ul>
      )}
      <Pager basePath={data.basePath} pageNumber={data.paging.pageNumber} pageCount={data.paging.pageCount} label="Fan stories pages" />
      {showForm ? <StoryForm form={data.form} signInPage={signInPage} basePath={data.basePath} id={id} /> : null}
    </section>
  );
}

export const fanStoriesComponent = defineComponent<Props, Data>({
  type: "fan-stories",
  // What a signed-in Fan sees.
  perVisitor: true,
  name: "Fan stories",
  description: "Stories and photos from the Artist's Fans, shown once Staff approve them, with an optional form for signed-in Fans to send their own.",
  schema,
  defaults: { heading: "Fan stories", pageSize: "10", showForm: true, signInPage: "/fan-club" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "pageSize",
      label: "Stories per page",
      kind: "select",
      options: [
        { value: "5", label: "5" },
        { value: "10", label: "10" },
        { value: "20", label: "20" },
      ],
    },
    { name: "showForm", label: "Let signed-in Fans send stories here", kind: "checkbox" },
    { name: "signInPage", label: "Fan club Page", kind: "text", hint: "The address of the Page with the Fan club Component, such as /fan-club. Signed-out visitors are sent there to sign in." },
  ],
  async load({ pageSize, showForm }, context) {
    const size = Number(pageSize);
    const { offset, limit } = pageWindow(0, size, context.pageNumber);
    const today = isoSiteDate(context.now);
    const [{ stories, total }, past] = await Promise.all([
      approvedFanStories(context.db, context.artistId, { offset, limit }),
      showForm && context.fan ? pastGigs(context.db, context.artistId, today, { limit: 200, offset: 0 }) : null,
    ]);
    const gigPattern = context.detailPatterns.gig;
    const asked = context.query.get("story");
    const notice = asked === "sent" || (FAN_STORY_PROBLEMS as readonly string[]).includes(asked ?? "") ? (asked as "sent" | FanStoryProblem) : null;
    const samples = total === 0 && context.isPreview === true;
    return {
      total,
      basePath: context.basePath,
      paging: { pageNumber: context.pageNumber, pageCount: pageWindow(total, size, context.pageNumber).pageCount },
      stories: samples
        ? sampleStories(context.now)
        : stories.map(({ approvedAt, gig, ...story }) => ({
        ...story,
        approvedOn: isoSiteDate(approvedAt),
        gig: gig ? { name: gig.name, href: gigPattern ? fillUrlPattern(gigPattern, { slug: gig.slug, date: middayOf(gig.date) }) : null } : null,
      })),
      form: past
        ? { gigs: past.gigs.map((gig) => ({ id: gig.id, label: `${gigName(gig)}, ${formatSiteDay(gig.date, "short")}` })), notice, photo: Number(context.query.get("photo")) || null }
        : null,
    };
  },
  classNames: [
    { selector: ".c-fan-stories", description: "Fan stories: the whole list and form" },
    { selector: ".c-fan-stories__heading", description: "Fan stories: its heading" },
    { selector: ".c-fan-stories__empty", description: "Fan stories: the message when there are none yet" },
    { selector: ".c-fan-stories__list", description: "Fan stories: the list of stories" },
    { selector: ".c-fan-stories__story", description: "Fan stories: one story" },
    { selector: ".c-fan-stories__title", description: "Fan stories: a story's title" },
    { selector: ".c-fan-stories__meta", description: "Fan stories: who wrote it, its gig and date" },
    { selector: ".c-fan-stories__body", description: "Fan stories: a paragraph of a story" },
    { selector: ".c-fan-stories__photos", description: "Fan stories: a story's photos" },
    { selector: ".c-fan-stories__photo", description: "Fan stories: one photo" },
    { selector: ".c-fan-stories__sign-in", description: "Fan stories: the sign-in link signed-out visitors see instead of the form" },
    { selector: ".c-fan-stories__form", description: "Fan stories: the form to send a story" },
    { selector: ".c-fan-stories__form-heading", description: "Fan stories: the form's heading" },
    { selector: ".c-fan-stories__notice", description: "Fan stories: the message after sending" },
    { selector: ".c-fan-stories__error", description: "Fan stories: the message when something in the form isn't right" },
    { selector: ".c-fan-stories__label", description: "Fan stories: a form label" },
    { selector: ".c-fan-stories__input", description: "Fan stories: a form box (text, story, gig, photo description)" },
    { selector: ".c-fan-stories__photo-field", description: "Fan stories: one photo's file and description in the form" },
    { selector: ".c-fan-stories__button", description: "Fan stories: the Send story button" },
  ],
  css: `.c-fan-stories {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-fan-stories__heading {
  margin-block-end: var(--bc-space-3);
}
.c-fan-stories__list {
  display: grid;
  gap: var(--bc-space-4);
  padding: 0;
  list-style: none;
}
.c-fan-stories__meta {
  color: var(--bc-color-muted-text);
}
.c-fan-stories__photos {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 14rem), 1fr));
  gap: var(--bc-space-2);
  margin-block-start: var(--bc-space-2);
}
.c-fan-stories__photo {
  width: 100%;
  height: auto;
  border-radius: var(--bc-radius);
}
.c-fan-stories__form {
  display: grid;
  gap: var(--bc-space-2);
  margin-block-start: var(--bc-space-4);
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-fan-stories__label,
.c-fan-stories__notice,
.c-fan-stories__error {
  font-weight: 700;
}
.c-fan-stories__input {
  width: 100%;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font: inherit;
}
.c-fan-stories__photo-field {
  display: grid;
  gap: var(--bc-space-1);
  border: 1px solid currentColor;
  border-radius: var(--bc-radius);
}
.c-fan-stories__button {
  justify-self: start;
  min-height: 44px;
}`,
  render: FanStories,
});
