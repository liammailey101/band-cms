import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

/** A titled card holding one section of an admin screen; its title is an h2, or deeper for a card nested in another. */
export function SectionCard({
  title,
  className,
  children,
  level = 2,
  headingId,
}: {
  title: string;
  /** The heading's id, for something outside to name the card by. */
  headingId?: string;
  className?: string;
  children: ReactNode;
  level?: 2 | 3 | 4 | 5 | 6;
}) {
  const Heading = `h${level}` as const;
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>
          <Heading id={headingId} className="text-base font-semibold">{title}</Heading>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">{children}</CardContent>
    </Card>
  );
}
