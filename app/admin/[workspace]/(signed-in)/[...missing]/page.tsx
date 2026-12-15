import { notFound } from "next/navigation";
import { requireStaff } from "@/admin/request-context";

type Props = { params: Promise<{ workspace: string }> };

/** Any admin address no screen has: Page not found inside the app shell, rather than the bare default (#253). */
export default async function MissingScreen({ params }: Props) {
  const { workspace: slug } = await params;
  // Like every screen, check the session itself: on client navigation the layout may not run again.
  await requireStaff(slug);
  notFound();
}
