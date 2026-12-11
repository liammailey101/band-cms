import type { Metadata } from "next";
import { GalleryOrderScreen } from "@/admin/gallery-order-screen";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
};

export const metadata: Metadata = { title: "Order of Photo galleries" };

/** Set the hand-set order of an Artist's Photo galleries. For Editors of the Artist and owners. */
export default function PhotoGalleryOrderScreen(props: Props) {
  return <GalleryOrderScreen kind="photo-gallery" {...props} />;
}
