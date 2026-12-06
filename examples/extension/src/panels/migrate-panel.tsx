import {
  describeMigration,
  messageOf,
  OLDER_RELEASE,
  OLDER_RELEASE_PREFIX,
  plantOlderRelease,
  versionFailureLabel,
  versionLabel,
} from "@examples/schema";
import type { MigrationLine } from "@examples/schema";
import {
  Alert,
  Badge,
  Button,
  Card,
  Code,
  Field,
  MigrationReport,
  Outcome,
  Prose,
} from "@examples/ui";
import { useEffect, useState } from "react";
import { browser } from "wxt/browser";

import { older } from "../store/storages";

/** Writes past the library, the way an older release of the extension would have left it. */
async function plant(): Promise<void> {
  await plantOlderRelease(older, (name, value) => browser.storage.local.set({ [name]: value }));
}

/** What `storedVersion` answers for the layout, as text. */
async function layoutVersion(): Promise<string> {
  try {
    return versionLabel(await older.storedVersion("layout"));
  } catch (error) {
    return versionFailureLabel(error);
  }
}

export function MigratePanel() {
  const [lines, setLines] = useState<ReadonlyArray<MigrationLine> | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [version, setVersion] = useState<string | undefined>();

  /* Asked again on every change the area reports, which includes what a migration saves and a clear on another card. Only the latest answer is kept, since a change and the read it starts can overlap with the next. */
  useEffect(() => {
    let live = true;
    let latest = 0;

    const refresh = (): void => {
      const ticket = (latest += 1);

      void layoutVersion().then((next) => {
        if (live && ticket === latest) setVersion(next);
      });
    };

    refresh();
    const subscription = older.adapter.subscribe?.(refresh);

    return () => {
      live = false;
      subscription?.stop();
    };
  }, []);

  const run = (work: () => Promise<void>): void => {
    void work().then(
      () => {
        setProblem(undefined);
      },
      (error: unknown) => {
        setProblem(messageOf(error));
      },
    );
  };

  return (
    <Card
      title="Migrating everything up front"
      lead="Plant what an older release left behind, then bring every key up to date in one call."
      aside={<Badge tone="info">migrate</Badge>}
      how={
        <>
          <p>
            A read brings only the key it reads up to date, so a key nothing reads keeps its old
            shape and its old name. <Code>migrate()</Code> reads every key as <Code>get</Code>{" "}
            would, in one call to the area, and saves what each read would save, then says what it
            did.
          </p>
          <ul className="list-disc space-y-1 pl-4">
            {OLDER_RELEASE.map((planted) => (
              <li key={planted.key}>
                <Code>{planted.key}</Code>: <Prose text={planted.becomes} />
              </li>
            ))}
          </ul>
          <p>
            Nothing is deleted or thrown for what it finds, whatever the invalid-data policy. The
            values live under <Code>{OLDER_RELEASE_PREFIX}</Code>, which no other card reads, so
            nothing brings them forward before the button does.
          </p>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 rounded-lg border border-line bg-inset px-3 py-2">
        <Outcome label={<Code>storedVersion(&quot;layout&quot;)</Code>}>
          <output aria-label="Layout stored at version">
            <Badge tone="info">{version ?? "reading…"}</Badge>
          </output>
        </Outcome>
      </div>

      <div className="divide-y divide-line">
        <Field
          label="An older release's data"
          hint={
            <Prose
              text={`Four values under \`${OLDER_RELEASE_PREFIX}\` in \`local\`, each left the way an earlier release would have.`}
            />
          }
        >
          <Button onClick={() => run(plant)}>Plant it</Button>
          <Button
            onClick={() =>
              run(async () => {
                setLines(undefined);
                await older.clear();
              })
            }
          >
            Clear
          </Button>
        </Field>

        <Field
          label="Every key at once"
          hint="Brings forward, moves and repairs what it can, and reports the rest."
        >
          <Button
            tone="primary"
            onClick={() =>
              run(async () => {
                setLines(describeMigration(await older.migrate()));
              })
            }
          >
            migrate()
          </Button>
        </Field>
      </div>

      {problem === undefined ? null : <Alert className="mt-3">{problem}</Alert>}

      {lines === undefined ? null : (
        <div className="mt-3">
          {lines.length === 0 ? (
            <p className="text-xs text-faint">Every key was empty, so there was nothing to do.</p>
          ) : (
            <MigrationReport rows={lines} label="Migration report" />
          )}
        </div>
      )}
    </Card>
  );
}
