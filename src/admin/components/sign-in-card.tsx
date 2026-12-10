import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { WorkspaceMark } from "./workspace-mark";

/** The centred card the signed-out screens (sign-in, verify) sit in. */
export function SignInCard({ title, workspaceName, children }: { title: string; workspaceName: string; children: ReactNode }) {
  return (
    <main id="main" className="flex min-h-screen flex-col items-center justify-center gap-5 px-6 py-10">
      <WorkspaceMark name={workspaceName} size="lg" />
      <Card className="w-full max-w-[400px]">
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
