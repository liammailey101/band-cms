import { permanentRedirect } from "next/navigation";
import { adminPath } from "@/admin/request-context";

type Props = { params: Promise<{ workspace: string; site: string }> };

/** The Theme screen became the Look screen (#298): old links and bookmarks go there. */
export default async function ThemeScreen({ params }: Props) {
  const { workspace, site } = await params;
  permanentRedirect(adminPath(workspace, `/sites/${encodeURIComponent(site)}/look`));
}
