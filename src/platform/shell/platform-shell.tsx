import { BuildingIcon, HistoryIcon, LayoutDashboardIcon, LifeBuoyIcon, SparklesIcon, TrendingUpIcon, UserCogIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ShellFrame } from "../../admin/shell/shell-frame";
import { Disclosure } from "../../admin/shell/disclosure";
import { THEME_PREFERENCES, type ThemePreference } from "../../admin/theme-preference";
import type { PlatformRole } from "../../db/schema";
import { PLATFORM_ROLE_NAMES } from "../platform-staff";
import { platformNav, type PlatformNavIcon } from "./platform-nav";

const ICONS: Record<PlatformNavIcon, LucideIcon> = {
  overview: LayoutDashboardIcon,
  workspaces: BuildingIcon,
  help: LifeBuoyIcon,
  ai: SparklesIcon,
  business: TrendingUpIcon,
  log: HistoryIcon,
  staff: UserCogIcon,
};

const THEME_NAMES: Record<ThemePreference, string> = { light: "Light", dark: "Dark", system: "System" };

type Props = {
  path: string;
  staff: { name: string; email: string; role: PlatformRole };
  theme: ThemePreference;
  /** Where the screen sits below its sidebar item, such as a Workspace's name, for the breadcrumb. */
  item?: { label: string; href: string } | null;
  children: ReactNode;
};

/**
 * Every signed-in Platform admin screen (ADR 0012): the customer admin's
 * Studio shell with a deep purple accent (set by the layout) and a
 * "Platform" label, so it is never mistaken for a Workspace's admin.
 */
export function PlatformShell({ path, staff, theme, item = null, children }: Props) {
  const items = platformNav({ path, role: staff.role });
  const current = items.find((i) => i.current);

  const sidebar = (
    <>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary font-heading text-xs font-semibold text-primary-foreground">
          BC
        </span>
        <Link href="/" className="grid min-w-0 leading-tight">
          <span className="truncate font-heading text-[15px] font-semibold">Band CMS</span>
          <span className="text-xs font-medium text-accent-foreground">Platform</span>
        </Link>
      </div>

      <nav aria-label="Platform admin" className="flex-1 overflow-y-auto px-3 pb-4">
        <ul className="mt-1 grid gap-0.5">
          {items.map((entry) => {
            const Icon = ICONS[entry.icon];
            return (
              <li key={entry.href}>
                <Link
                  href={entry.href}
                  aria-current={entry.current ? "page" : undefined}
                  className="flex h-9 items-center gap-2.5 rounded-md px-2 text-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-accent-foreground"
                >
                  <Icon aria-hidden="true" strokeWidth={1.75} className="size-[18px] shrink-0" />
                  {entry.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t p-3">
        <Disclosure
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-muted"
          panelClassName="absolute inset-x-0 bottom-full z-50 mb-2 grid gap-3 rounded-lg border bg-popover p-3 shadow-popover"
          label={
            <span className="grid min-w-0">
              <span className="truncate font-medium">{staff.name}</span>
              <span className="truncate text-xs text-muted-foreground">{`${PLATFORM_ROLE_NAMES[staff.role]}, ${staff.email}`}</span>
            </span>
          }
        >
          <form method="post" action="/theme-preference" className="grid gap-1.5">
            <input type="hidden" name="back" value={path} />
            <p id="theme-choice" className="text-xs font-medium text-muted-foreground">
              Theme
            </p>
            <div role="group" aria-labelledby="theme-choice" className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
              {THEME_PREFERENCES.map((choice) => (
                <button
                  key={choice}
                  type="submit"
                  name="theme"
                  value={choice}
                  aria-pressed={theme === choice}
                  className="h-9 rounded-md text-xs hover:bg-card aria-pressed:bg-card aria-pressed:font-medium aria-pressed:ring-1 aria-pressed:ring-border"
                >
                  {THEME_NAMES[choice]}
                </button>
              ))}
            </div>
          </form>
          <form method="post" action="/sign-out">
            <button type="submit" className="flex h-9 w-full items-center rounded-md px-2 text-left hover:bg-muted">
              Sign out
            </button>
          </form>
        </Disclosure>
      </div>
    </>
  );

  const crumbs = [
    { label: "Platform", href: "/" },
    ...(current && current.href !== "/" ? [{ label: current.label, href: current.href }] : []),
    ...(item ? [item] : []),
  ];
  const topBar = (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
        {crumbs.map((crumb, i) => (
          <li key={crumb.href + i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span aria-hidden="true">/</span> : null}
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="truncate font-medium text-foreground">
                {crumb.label}
              </span>
            ) : (
              <Link href={crumb.href} className="truncate hover:text-foreground hover:underline">
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );

  return (
    <ShellFrame sidebar={sidebar} topBar={topBar} path={path}>
      {children}
    </ShellFrame>
  );
}
