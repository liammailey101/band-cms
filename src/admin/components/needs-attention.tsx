import type { FormProblem } from "../forms/problems";
import { workspaceErrorMessage } from "../workspace-error";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";

/** In a list: a live item that breaks the publish rules (#121). It stays live. */
export function NeedsAttentionBadge() {
  return <Badge variant="warning">Needs attention</Badge>;
}

/** On a live item's screen: what it lacks, as it would be refused if published (or, for what is live on save, saved) now. Nothing when it lacks nothing. */
export function NeedsAttentionNotice({ problems, className, until = "published" }: { problems: FormProblem[] | undefined; className?: string; until?: "published" | "saved" }) {
  if (!problems || problems.length === 0) return null;
  const messages = [...new Set(problems.map((problem) => workspaceErrorMessage(problem.code)))];
  return (
    <Alert role="status" className={className}>
      <AlertTitle>Needs attention</AlertTitle>
      <AlertDescription>
        <p>{`It stays live, but it needs these before it can be ${until} again:`}</p>
        <ul className="list-disc pl-5">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
