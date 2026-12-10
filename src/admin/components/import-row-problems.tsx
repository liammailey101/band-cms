import type { ImportRowProblem } from "@/db/schema";
import { SectionCard } from "./section-card";

/** Rows of an imported spreadsheet with a problem, each by its row number in the spreadsheet. */
export function ImportRowProblems({ title, problems, children }: { title: string; problems: ImportRowProblem[]; children?: React.ReactNode }) {
  if (problems.length === 0) return null;
  return (
    <SectionCard title={title}>
      {children}
      <ul className="grid gap-1 text-sm">
        {problems.map((p) => (
          <li key={p.row}>
            <span className="font-medium">{`Row ${p.row}:`}</span>
            {` ${p.problem}`}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
