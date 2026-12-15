import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { musicGroup } from "../content/artist-structured-data";
import { fileAbout, photoDownloadAbout } from "../media/file-about";
import { ArtistBio, artistBioComponent, Downloads, downloadsComponent, PressPhotos, pressPhotosComponent, TechRider } from "./artist";
import { Footer, footerComponent } from "./site-chrome";

const photo = { id: "m1", kind: "image", title: "Band in the yard", alt: "The band in a back yard", width: 3000, height: 2000, src: "/_media/m1/w2400.webp", srcSet: "/_media/m1/w640.webp 640w, /_media/m1/w2400.webp 2400w", caption: "", credit: "", focus: null } as const;

const profile = {
  name: "The Undertones",
  shortBio: "Derry punk.",
  longBio: [{ type: "paragraph", text: "Formed in 1975." }],
  genre: "Punk",
  logo: null,
  heroImages: [],
  socialLinks: [{ label: "Instagram", url: "https://instagram.com/theundertones" }],
  supporterLinks: [],
  pressPhotos: [],
  techRider: null,
  booking: { name: "", email: "", phone: "" },
};

describe("What a download is, said with its link", () => {
  it("names a file's type and size", () => {
    expect(fileAbout({ filename: "logo-pack.zip", contentType: "application/zip", size: 2_400_000 })).toBe("ZIP, 2.3 MB");
    expect(fileAbout({ filename: "one-sheet.pdf", contentType: "application/pdf", size: 180_000 })).toBe("PDF, 176 KB");
    expect(fileAbout({ filename: "rider", contentType: "application/pdf", size: 900 })).toBe("PDF, 1 KB");
    expect(fileAbout({ filename: "rider", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", size: 900 })).toBe("File, 1 KB");
  });

  it("names a press photo's download as WebP, with its size in pixels", () => {
    expect(photoDownloadAbout(photo)).toBe("WebP, 2400 × 1600 pixels");
    expect(photoDownloadAbout({ ...photo, src: "/_media/m1/w1200.webp?v=2" })).toBe("WebP, 1200 × 800 pixels");
    expect(photoDownloadAbout({ ...photo, src: "/sample.svg" })).toBe("Image");
  });

  it("puts it in the link of every download, press photo and tech rider", () => {
    const downloads = renderToStaticMarkup(<Downloads {...(downloadsComponent.defaults as Parameters<typeof Downloads>[0])} data={[{ href: "/f", label: "Download logo pack", about: "ZIP, 2.3 MB" }]} />);
    expect(downloads).toMatch(/<a [^>]*>Download logo pack<span class="c-downloads__about"> \(ZIP, 2.3 MB\)<\/span><\/a>/);
    const photos = renderToStaticMarkup(<PressPhotos {...(pressPhotosComponent.defaults as Parameters<typeof PressPhotos>[0])} data={[photo]} />);
    expect(photos).toContain("(WebP, 2400 × 1600 pixels)");
    const rider = renderToStaticMarkup(<TechRider label="" data={{ href: "/r", about: "PDF, 176 KB" }} />);
    expect(rider).toContain("Download the tech rider<span class=\"c-tech-rider__about\"> (PDF, 176 KB)</span>");
  });
});

describe("Artist bio with its photo", () => {
  it("sets the photo beside the bio with the Sidebar layout primitive, when set to", () => {
    const props = { ...(artistBioComponent.defaults as Parameters<typeof ArtistBio>[0]), showPhoto: true };
    const html = renderToStaticMarkup(<ArtistBio {...props} data={{ profile, logo: null, photo } as never} />);
    expect(html).toContain('class="c-artist-bio__inner bc-sidebar"');
    expect(html.indexOf("c-artist-bio__photo")).toBeLessThan(html.indexOf("Formed in 1975."));
    expect(html).toContain('alt="The band in a back yard"');
    expect(renderToStaticMarkup(<ArtistBio {...props} showPhoto={false} data={{ profile, logo: null, photo } as never} />)).not.toContain("bc-sidebar");
  });
});

describe("The Artist as structured data", () => {
  it("is a schema.org MusicGroup with its genre, short bio and social links", () => {
    expect(musicGroup(profile as never)).toEqual({
      "@context": "https://schema.org",
      "@type": "MusicGroup",
      name: "The Undertones",
      description: "Derry punk.",
      genre: "Punk",
      sameAs: ["https://instagram.com/theundertones"],
    });
  });

  it("goes on every Page in the footer", () => {
    const html = renderToStaticMarkup(<Footer {...(footerComponent.defaults as Parameters<typeof Footer>[0])} data={{ social: [], year: 2027, name: "The Undertones", group: musicGroup(profile as never) }} />);
    expect(JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1])).toMatchObject({ "@type": "MusicGroup", name: "The Undertones" });
  });
});
