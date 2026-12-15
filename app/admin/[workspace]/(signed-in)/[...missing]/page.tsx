import { notFound } from "next/navigation";

/** Any admin address no screen has: Page not found inside the app shell, rather than the bare default (#253). */
export default function MissingScreen() {
  notFound();
}
