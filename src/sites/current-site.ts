import { headers } from "next/headers";
import { cache } from "react";
import { getDb } from "../db/client";
import { loadPublishedPage } from "./load-page";
import { platformDomain } from "../routing/platform-domain";
import { resolveSiteByHost } from "./resolve-site";

/** The published Page this request asks for, on the Site its host name points at. */
export const getRequestedPage = cache(async (pathSegments: string[] | undefined) => {
  const host = (await headers()).get("host") ?? "";
  const db = getDb();
  const site = await resolveSiteByHost(db, host, platformDomain());
  if (!site) return null;
  const path = "/" + (pathSegments ?? []).join("/");
  return loadPublishedPage(db, site.id, path);
});
