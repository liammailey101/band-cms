import Link from "next/link";
import { platformDomain } from "../routing/platform-domain";
import { siteAddress } from "./paths";

type Props = {
  adminOrigin: string;
  sites: { id: string; name: string; subdomain: string }[];
  /** Where to edit a Site's Pages, for those who may. */
  pagesHref?: (siteId: string) => string;
};

/** An Artist's Sites, each linked at its free platform address. */
export function SiteList({ adminOrigin, sites, pagesHref }: Props) {
  return (
    <ul className="grid gap-1 text-sm">
      {sites.map((site) => {
        const address = siteAddress(adminOrigin, site.subdomain, platformDomain());
        return (
          <li key={site.id}>
            <span className="font-medium">{`${site.name}: `}</span>
            <a href={address} className="text-primary underline underline-offset-4">
              {address}
            </a>
            {pagesHref ? (
              <>
                {" · "}
                <Link href={pagesHref(site.id)} className="text-primary underline underline-offset-4">
                  Pages<span className="sr-only">{` of ${site.name}`}</span>
                </Link>
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
