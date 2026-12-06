import { Code } from "./code";
import { Badge } from "./surfaces";
import type { BadgeTone } from "./surfaces";

export interface MigrationReportRow {
  readonly key: string;
  readonly status: string;
  readonly tone: BadgeTone;
  /** What happened, in a few words. */
  readonly detail: string;
}

export interface MigrationReportProps {
  readonly rows: ReadonlyArray<MigrationReportRow>;
  /** Names the list for a screen reader and for a browser test. */
  readonly label: string;
}

/** What a migration did, one key to a line: the key, its status and a few words. Knows nothing about running one. */
export function MigrationReport({ rows, label }: MigrationReportProps) {
  return (
    <ul aria-label={label} className="space-y-1.5">
      {rows.map((row) => (
        <li
          key={row.key}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-inset px-3 py-2"
        >
          <Code>{row.key}</Code>
          <Badge tone={row.tone}>{row.status}</Badge>
          <span className="min-w-0 flex-1 font-mono text-[11px] text-soft">{row.detail}</span>
        </li>
      ))}
    </ul>
  );
}
