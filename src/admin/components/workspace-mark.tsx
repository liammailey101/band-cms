/** The two letters on a Workspace's mark: "Midnight Mango" → "MM". */
export function workspaceInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** A Workspace's mark: a dark tile with its initials. Decorative: its name is always shown beside or below it. */
export function WorkspaceMark({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg bg-foreground font-heading font-semibold text-background ${size === "lg" ? "size-11 text-sm" : "size-8 text-xs"}`}
    >
      {workspaceInitials(name)}
    </span>
  );
}
