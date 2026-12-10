import Link from "next/link";
import { platformDomain } from "../routing/platform-domain";
import { siteAddress } from "./paths";

type Props = {
  adminOrigin: string;
  sites: { id: string; name: string; subdomain: string }[];
  /** The admin address of a Site (its Pages; its Theme is under `/theme`), for those who may design it. */
  designHref?: (siteId: string) => string;
};

/** An Artist's Sites, each linked at its free platform address. */
export function SiteList({ adminOrigin, sites, designHref }: Props) {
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
            {designHref ? (
              <>
                {" · "}
                <Link href={designHref(site.id)} className="text-primary underline underline-offset-4">
                  Pages<span className="sr-only">{` of ${site.name}`}</span>
                </Link>
                {" · "}
                <Link href={`${designHref(site.id)}/theme`} className="text-primary underline underline-offset-4">
                  Theme<span className="sr-only">{` of ${site.name}`}</span>
                </Link>
              </>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
