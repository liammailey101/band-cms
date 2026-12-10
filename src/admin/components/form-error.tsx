import { Alert, AlertDescription } from "../ui/alert";

/** The message for a refused form, announced to screen readers; nothing when there is none. */
export function FormError({ message, className }: { message: string | null; className?: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className={className}>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
