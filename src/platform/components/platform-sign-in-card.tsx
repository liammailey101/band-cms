import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../../admin/ui/card";

/** The centred card the Platform admin's signed-out screens sit in, under the Band CMS Platform mark. */
export function PlatformSignInCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main id="main" className="flex min-h-screen flex-col items-center justify-center gap-5 px-6 py-10">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-lg bg-primary font-heading text-sm font-semibold text-primary-foreground">
          BC
        </span>
        <span className="grid leading-tight">
          <span className="font-heading text-base font-semibold">Band CMS</span>
          <span className="text-xs font-medium text-accent-foreground">Platform</span>
        </span>
      </div>
      <Card className="w-full max-w-[440px]">
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl leading-tight font-semibold">{title}</h1>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">{children}</CardContent>
      </Card>
    </main>
  );
}
