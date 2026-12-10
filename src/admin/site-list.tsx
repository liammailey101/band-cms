import { platformDomain } from "../routing/platform-domain";
import { siteAddress } from "./paths";

type Props = {
  adminOrigin: string;
  sites: { id: string; name: string; subdomain: string }[];
};

/** An Artist's Sites, each linked at its free platform address. */
export function SiteList({ adminOrigin, sites }: Props) {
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
          </li>
        );
      })}
    </ul>
  );
}
