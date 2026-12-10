import type { ReactNode } from "react";
import { Alert, AlertDescription } from "../ui/alert";

/** A polite status message, such as "Invitation sent": read out without interrupting. */
export function Notice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Alert role="status" className={className}>
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
