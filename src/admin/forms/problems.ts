import { WORKSPACE_ERROR_MESSAGES, WorkspaceError, type WorkspaceErrorCode } from "../workspace-error";
import type { CheckResult, ProblemCode } from "./rules";

/** One thing wrong with a posted form: the field at fault ("" for the form as a whole) and why. */
export type FormProblem = { field: string; code: WorkspaceErrorCode; detail?: string };

/** A form refused for every problem found in it, not just the first. Still a WorkspaceError naming the first. */
export class FormProblems extends WorkspaceError {
  constructor(readonly problems: FormProblem[]) {
    super(problems[0].code, problems[0].field || undefined, problems[0].detail);
  }
}

/**
 * The value a rule passed, or a refusal of `field` with the rule's problem, or the form's own
 * wording of it from `messages` (the field's SettingsField `messages`, so the browser says the same).
 */
export function need<T>(result: CheckResult<T>, field: string, messages: ProblemMessages = {}): T {
  if (!result.ok) throw new WorkspaceError(messages[result.code] ?? result.code, field);
  return result.value;
}

/** A form's own wording for a rule's problems, such as "Enter the venue." for a missing name. */
export type ProblemMessages = Partial<Record<ProblemCode, WorkspaceErrorCode>>;

type Checks = Record<string, () => unknown>;
type Checked<T extends Checks> = { [K in keyof T]: Awaited<ReturnType<T[K]>> };

/** The problems a refusal names; anything that is not a refusal is thrown on. */
function problemsOf(error: unknown, name: string): FormProblem[] {
  if (!(error instanceof WorkspaceError)) throw error;
  if (error instanceof FormProblems) return error.problems;
  return [{ field: error.field ?? name, code: error.code, ...(error.detail ? { detail: error.detail } : {}) }];
}

/** Collects each check's value or problems; `done` throws FormProblems if any check refused. */
function collector() {
  const values: Record<string, unknown> = {};
  const problems: FormProblem[] = [];
  return {
    pass: (name: string, value: unknown) => void (values[name] = value),
    refuse: (name: string, error: unknown) => void problems.push(...problemsOf(error, name)),
    done<T>() {
      if (problems.length > 0) throw new FormProblems(problems);
      return values as T;
    },
  };
}

/**
 * Check every field of a form: each check returns the field's value or throws a WorkspaceError.
 * All the values, when every check passes; otherwise FormProblems with every refusal, in field order.
 */
export function checkFields<T extends Checks>(checks: T): Checked<T> {
  const found = collector();
  for (const [name, check] of Object.entries(checks)) {
    try {
      found.pass(name, check());
    } catch (error) {
      found.refuse(name, error);
    }
  }
  return found.done<Checked<T>>();
}

/** checkFields for forms whose checks look things up, such as whether a chosen photo is the Artist's own. Checks run one at a time, in order. */
export async function checkFieldsAsync<T extends Checks>(checks: T): Promise<Checked<T>> {
  const found = collector();
  for (const [name, check] of Object.entries(checks)) {
    try {
      found.pass(name, await check());
    } catch (error) {
      found.refuse(name, error);
    }
  }
  return found.done<Checked<T>>();
}

/** The address settings that carry a refused form's problems back to it: the first as `error`/`field`, all as `problems`. */
export function problemsQuery(problems: FormProblem[]) {
  // Such as which video in a list is at fault. Only one field says so (a list's), so the first that does is kept.
  const detail = problems.find((p) => p.detail)?.detail;
  return new URLSearchParams({
    error: problems[0].code,
    ...(problems[0].field ? { field: problems[0].field } : {}),
    ...(problems.length > 1 ? { problems: problems.map((p) => `${p.field}:${p.code}`).join(",") } : {}),
    ...(detail ? { detail } : {}),
  }).toString();
}

export type ShownProblem = FormProblem & { message: string };

/** A refused form's problems from its address, each with its message; codes that are not ours are left out. */
export function problemsFromQuery(query: { error?: string; field?: string; problems?: string }): ShownProblem[] {
  const listed = query.problems
    ? query.problems.split(",").flatMap((pair) => {
        const at = pair.lastIndexOf(":");
        return at < 0 ? [] : [{ field: pair.slice(0, at), code: pair.slice(at + 1) }];
      })
    : query.error
      ? [{ field: query.field ?? "", code: query.error }]
      : [];
  return listed.flatMap(({ field, code }) =>
    Object.hasOwn(WORKSPACE_ERROR_MESSAGES, code) ? [{ field, code: code as WorkspaceErrorCode, message: WORKSPACE_ERROR_MESSAGES[code as WorkspaceErrorCode] }] : [],
  );
}

/** A screen's title, with "Error: " in front while its form shows problems (GOV.UK pattern). */
export function titleWithProblems(title: string, query: { error?: string; field?: string; problems?: string }) {
  return problemsFromQuery(query).length > 0 ? `Error: ${title}` : title;
}
