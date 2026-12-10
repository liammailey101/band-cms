import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { requireStaff } from "@/admin/request-context";
import { MIN_QUERY_LENGTH, PER_KIND, searchAdmin } from "@/admin/search/admin-search";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<{ q?: string | string[] }> };

export const metadata: Metadata = { title: "Search" };

/** Pages and Content found by the top-bar search, each linking to its screen. */
export default async function SearchScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const raw = (await searchParams).q;
  const query = (Array.isArray(raw) ? raw[0] : raw)?.slice(0, 200) ?? "";
  const { staff } = await requireStaff(slug);
  const results = await searchAdmin(getDb(), staff, slug, query);
  const searched = query.trim().length > 0;

  return (
    <>
      <PageHeader title="Search">Pages and Content in the Artists you work on.</PageHeader>
      <form method="get" role="search" className="mb-8 flex max-w-xl flex-wrap items-end gap-3">
        <div className="grid min-w-0 flex-1 gap-2">
          <Label htmlFor="search-q">Search for</Label>
          <Input id="search-q" type="search" name="q" defaultValue={query} maxLength={200} />
        </div>
        <Button type="submit">Search</Button>
      </form>
      {!searched ? null : results.length === 0 ? (
        <p role="status">
          {query.trim().length < MIN_QUERY_LENGTH ? `Type at least ${MIN_QUERY_LENGTH} letters.` : `Nothing found for “${query.trim()}”.`}
        </p>
      ) : (
        <section aria-labelledby="results-heading">
          <h2 id="results-heading" className="mb-3 text-lg font-semibold">
            {`${results.length} found for “${query.trim()}”`}
          </h2>
          <p className="mb-3 text-sm text-muted-foreground">{`Up to ${PER_KIND} of each kind. Type more words to narrow it down.`}</p>
          <ul className="grid gap-2">
            {results.map((result) => (
              <li key={result.href} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card px-4 py-3">
                <Badge variant="muted">{result.kind}</Badge>
                <Link href={result.href} className="font-medium underline-offset-4 hover:underline">
                  {result.title}
                </Link>
                <span className="text-sm text-muted-foreground">{result.context}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
