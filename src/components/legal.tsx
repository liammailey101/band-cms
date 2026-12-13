import { z } from "zod";
import type { Db } from "../db/client";
import { CONSENT_DAYS, CONSENT_PATH, type ConsentChoice } from "../sites/consent";
import { LEGAL_DOCUMENTS, LEGAL_PATHS, LEGAL_TITLES } from "../sites/legal-documents";
import type { SiteLegalInfo } from "../sites/site-legal";
import { FAN_SESSION_LIFETIME_MS } from "../fans/fan-sign-in";
import { defineComponent } from "./definition";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The Site's privacy notice, cookie page or accessibility statement,
 * written from its legal settings and the services its live Pages use
 * (src/sites/site-legal.ts) each time it is shown. Every Site shows them at
 * /privacy, /cookies and /accessibility; a Designer can also put one on a
 * Page of their own. The cookie page lets visitors change their choice.
 */

const schema = z.object({ document: z.enum(LEGAL_DOCUMENTS) });
type Props = z.infer<typeof schema>;
type Data = { info: SiteLegalInfo; consent: ConsentChoice | null; path: string };

const longDate = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

function Contact({ info }: { info: SiteLegalInfo }) {
  if (!info.contactEmail && !info.postalAddress) return <p>{`Contact ${info.ownerName} through this Site.`}</p>;
  return (
    <ul>
      {info.contactEmail ? (
        <li>
          {"Email: "}
          <a href={`mailto:${info.contactEmail}`}>{info.contactEmail}</a>
        </li>
      ) : null}
      {info.postalAddress ? <li className="c-legal-page__address">{`Post: ${info.postalAddress}`}</li> : null}
    </ul>
  );
}

function Privacy({ info }: { info: SiteLegalInfo }) {
  return (
    <>
      <p>{`${info.ownerName} runs ${info.siteName} and is responsible for the personal data it collects (the data controller). This notice says what that is, why, and your rights under UK data protection law.`}</p>
      <h2>Who to contact</h2>
      <Contact info={info} />
      <h2>What we collect and why</h2>
      <ul>
        <li>
          When you visit, our hosting keeps server logs of requests (such as the page asked for and when) for a short time, to keep the Site
          working and secure. This is in our legitimate interests.
        </li>
        {info.analytics ? (
          <li>
            We count visits to this Site ourselves, without cookies and without storing anything on your device: which pages are viewed, which
            website sent you here, and how many people visit each day. To tell visitors apart for one day only, we mix your IP address and browser
            details with a random value that is replaced every day, and delete that mix when the day ends; we keep only the daily totals, which
            cannot identify you. This is in our legitimate interests, to see how the Site is used.
          </li>
        ) : null}
        {info.fanClub ? (
          <li>
            If you join the fan club, we keep your email address, member number, when you joined and signed in, and whether you agreed to emails
            from us (and when). We use them to run your membership, and send emails only if you agreed. Stories and photos you send are kept with
            your account. We keep these until you ask us to delete your account.
          </li>
        ) : null}
        {info.enquiryForms ? (
          <li>
            If you send an enquiry, we keep your email address and what you wrote, and email it to the people who answer enquiries for us. We use it
            only to reply to you, which is in our legitimate interests, and delete it when it is no longer needed.
          </li>
        ) : null}
        <li>We keep your cookie choice in a cookie on your device (see Cookies).</li>
      </ul>
      {info.fanClub ? (
        <p>
          We run your fan club membership because you asked to join (a contract with you), and send you emails only with your consent, which you
          can take back at any time.
        </p>
      ) : null}
      <h2>Services we use</h2>
      {info.services.length > 0 ? (
        <ul>
          {info.services.map((service) => (
            <li key={service.name}>
              {service.name}
              {service.purpose ? `: ${service.purpose}` : ""}
              {service.consent ? " It loads only if you allow cookies." : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p>This Site uses no other services beyond its hosting.</p>
      )}
      {info.services.some((service) => service.outsideUk) ? (
        <p>
          Some of these services are based outside the UK, such as in the United States, so data they get from you may be handled there under
          their own privacy policies.
        </p>
      ) : null}
      <h2>Your rights</h2>
      <p>
        You can ask for a copy of your data, to correct it or delete it, to restrict or object to how we use it, and to take back consent you gave
        (such as to emails) at any time. Contact us as above. If you are unhappy with how we handle your data, you can complain to the Information
        Commissioner&apos;s Office at <a href="https://ico.org.uk/make-a-complaint/">ico.org.uk</a>.
      </p>
    </>
  );
}

function Cookies({ info, consent, path }: Data) {
  const players = info.services.filter((service) => service.consent);
  return (
    <>
      <p>Cookies are small files a site keeps on your device. This Site uses only the cookies it needs to work, unless you allow others.</p>
      {info.analytics ? <p>This Site counts visits without cookies (see the privacy notice).</p> : null}
      <h2>Cookies this Site needs</h2>
      <ul>
        <li>{`bc_consent: remembers your cookie choice, for ${Math.round(CONSENT_DAYS / 30.4)} months.`}</li>
        <li>{`bc_fan: only if you join or sign in to the fan club, keeps you signed in until you sign out or for up to ${Math.round(FAN_SESSION_LIFETIME_MS / DAY_MS)} days.`}</li>
      </ul>
      <h2>Cookies you can allow</h2>
      {players.length > 0 ? (
        <>
          <p>These players set their own cookies when they load, so they load only if you allow cookies:</p>
          <ul>
            {players.map((service) => (
              <li key={service.name}>{service.name}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>None at the moment: this Site has no players or other services that set cookies.</p>
      )}
      <h2>Your choice</h2>
      <p>
        You can change your mind at any time here. Choosing essential cookies only stops players loading from then on; cookies they set before
        stay until you clear them in your browser&apos;s settings.
      </p>
      <p>
        {consent === "all"
          ? "You have allowed all cookies."
          : consent === "essential"
            ? "You have chosen essential cookies only."
            : "You have not chosen yet."}
      </p>
      <form method="post" action={CONSENT_PATH} className="c-legal-page__choice">
        <input type="hidden" name="returnPath" value={path} />
        <button type="submit" name="choice" value="all" className="bc-button">
          Accept all cookies
        </button>
        <button type="submit" name="choice" value="essential" className="bc-button">
          Essential cookies only
        </button>
      </form>
    </>
  );
}

function Accessibility({ info }: { info: SiteLegalInfo }) {
  return (
    <>
      <p>{`${info.ownerName} wants as many people as possible to be able to use ${info.siteName}. You should be able to zoom in up to 400% without text going off the screen, get around it with a keyboard or speech recognition, and listen to it with a screen reader.`}</p>
      <h2>How accessible this Site is</h2>
      <p>
        This Site is built to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA. Images need a description before they can go
        live, and videos uploaded to the Site need captions.
      </p>
      <p>Some parts may not be fully accessible:</p>
      <ul>
        <li>players from other services, such as YouTube, Vimeo, Spotify or Bandcamp, are made by those services, and their videos may not have captions</li>
        <li>older documents, such as PDFs, may not work well with screen readers</li>
      </ul>
      <h2>Reporting problems</h2>
      <p>If you find a problem, or need something in a different format, tell us:</p>
      <Contact info={info} />
      <h2>If you are not happy with our reply</h2>
      <p>
        Contact the Equality Advisory and Support Service (<a href="https://www.equalityadvisoryservice.com/">equalityadvisoryservice.com</a>) in
        England, Scotland and Wales, or the Equality Commission for Northern Ireland (
        <a href="https://www.equalityni.org/">equalityni.org</a>).
      </p>
    </>
  );
}

export function LegalPage({ document, data }: Props & { data: Data }) {
  return (
    <article className={`c-legal-page c-legal-page--${document}`}>
      <h1>{LEGAL_TITLES[document]}</h1>
      {document === "privacy" ? <Privacy info={data.info} /> : document === "cookies" ? <Cookies {...data} /> : <Accessibility info={data.info} />}
      <p className="c-legal-page__updated">
        {data.info.updatedAt ? `Last updated ${longDate(data.info.updatedAt)}.` : null}
        {" "}
        {document !== "privacy" ? <a href={LEGAL_PATHS.privacy}>Privacy notice</a> : <a href={LEGAL_PATHS.cookies}>Cookies</a>}
      </p>
    </article>
  );
}

export const legalPageComponent = defineComponent<Props, Data>({
  type: "legal-page",
  name: "Privacy, cookies or accessibility",
  description: "The Site's privacy notice, cookie page or accessibility statement, written from its legal settings and kept up to date with the services it uses.",
  schema,
  defaults: { document: "privacy" },
  fields: [
    {
      name: "document",
      label: "Page",
      kind: "select",
      options: LEGAL_DOCUMENTS.map((document) => ({ value: document, label: LEGAL_TITLES[document] })),
    },
  ],
  load: async (_props, context) => ({
    // Imported when used: site-legal reads Themes, which read the Component registry this Component is in.
    info: await (await import("../sites/site-legal")).legalForSite(context.db as Db, { id: context.siteId, artistId: context.artistId }),
    consent: context.consent ?? null,
    path: context.basePath,
  }),
  classNames: [
    { selector: ".c-legal-page", description: "Privacy, cookies or accessibility: the whole page" },
    { selector: ".c-legal-page--privacy, .c-legal-page--cookies, .c-legal-page--accessibility", description: "Privacy, cookies or accessibility: which page" },
    { selector: ".c-legal-page__address", description: "Privacy, cookies or accessibility: the postal address" },
    { selector: ".c-legal-page__choice", description: "Cookies: the buttons that change the visitor's cookie choice" },
    { selector: ".c-legal-page__updated", description: "Privacy, cookies or accessibility: when it was last updated" },
  ],
  css: `.c-legal-page {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-legal-page h2 { margin-block: var(--bc-space-4) var(--bc-space-2); }
.c-legal-page p, .c-legal-page ul { margin-block-end: var(--bc-space-2); }
.c-legal-page__address { white-space: pre-line; }
.c-legal-page__choice {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
}
.c-legal-page__choice .bc-button { min-height: 44px; }
.c-legal-page__updated {
  margin-block-start: var(--bc-space-4);
  color: var(--bc-color-muted-text);
}`,
  render: LegalPage,
});
