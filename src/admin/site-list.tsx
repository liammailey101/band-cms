import { platformDomain } from "../routing/platform-domain";
import { siteAddress } from "./paths";

type Props = {
  adminOrigin: string;
  sites: { id: string; name: string; subdomain: string }[];
};

/** An Artist's Sites, each linked at its free platform address. */
export function SiteList({ adminOrigin, sites }: Props) {
  return (
    <ul>
      {sites.map((site) => {
        const address = siteAddress(adminOrigin, site.subdomain, platformDomain());
        return (
          <li key={site.id}>
            {`${site.name}: `}
            <a href={address}>{address}</a>
          </li>
        );
      })}
    </ul>
  );
}
