"use client";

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
import { notifyStorageChanged, useHydrated } from "@platform-storage/react";
import { isSyncStorageAdapter } from "@platform-storage/web";
import type { JsonValue } from "@platform-storage/web";
import { useState, useSyncExternalStore } from "react";

import { getOriginServerSnapshot, getOriginSnapshot, subscribeToOrigin } from "../store/origin";
import { older } from "../store/storage";

/* Through the adapter rather than `window`, so a backend that is not there plants nothing rather than throwing. A write the backend refuses is thrown on, so a plant that lands only partly is reported rather than shown as done. */
function writeRaw(name: string, value: JsonValue): void {
  const { adapter } = older;

  if (!isSyncStorageAdapter(adapter)) return;

  adapter.setSync(name, JSON.stringify(value));
}

/** What `storedVersionSync` answers for the layout, as text. Read during a render, where stored text that cannot be parsed must not take the page with it. */
function layoutVersion(): string {
  try {
    return versionLabel(older.storedVersionSync("layout"));
  } catch (error) {
    return versionFailureLabel(error);
  }
}

export function MigratePanel() {
  const [lines, setLines] = useState<ReadonlyArray<MigrationLine> | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const hydrated = useHydrated();

  /* Followed only to render again whenever the origin changes, here or on another card, since the version below is read during the render. */
  useSyncExternalStore(subscribeToOrigin, getOriginSnapshot, getOriginServerSnapshot);

  /* Read in the handler and handed to the setter, because a migration writes and an updater may run twice. */
  /* Planting goes past the library, so nothing announces it. The page is told either way, since a plant refused partway has still written what came before the refusal. */
  const plant = (): void => {
    void plantOlderRelease(older, writeRaw)
      .then(
        () => {
          setProblem(undefined);
        },
        (error: unknown) => {
          setProblem(messageOf(error));
        },
      )
      .finally(() => {
        notifyStorageChanged(older);
      });
  };

  const migrate = (): void => {
    try {
      const report = older.migrateSync();

      setLines(describeMigration(report));
      setProblem(undefined);
    } catch (error) {
      setProblem(messageOf(error));
    }

    /* A migration changes no key's value, so it announces nothing, and the inspector is told by hand. */
    notifyStorageChanged(older);
  };

  const clear = (): void => {
    older.clearSync();
    notifyStorageChanged(older);
    setLines(undefined);
  };

  return (
    <Card
      title="Migrating everything up front"
      lead="Plant what an older release left behind, then bring every key up to date in one call."
      aside={<Badge tone="info">migrateSync</Badge>}
      how={
        <>
          <p>
            A read brings only the key it reads up to date, so a key nothing reads keeps its old
            shape and its old name. <Code>migrateSync()</Code> reads every key as <Code>get</Code>{" "}
            would and saves what each read would save, then says what it did.
          </p>
          <ul className="list-disc space-y-1 pl-4">
            {OLDER_RELEASE.map((planted) => (
              <li key={planted.key}>
                <Code>{planted.key}</Code>: <Prose text={planted.becomes} />
              </li>
            ))}
          </ul>
          <p>
            Nothing is deleted or thrown for what it finds, whatever the invalid-data policy. A
            migration changes no key&rsquo;s value, so it announces nothing, and this card tells the
            page itself. The values live under <Code>{OLDER_RELEASE_PREFIX}</Code>, which no other
            card reads, so nothing brings them forward before the button does.
          </p>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 rounded-lg border border-line bg-inset px-3 py-2">
        <Outcome label={<Code>storedVersionSync(&quot;layout&quot;)</Code>}>
          <output aria-label="Layout stored at version">
            <Badge tone="info">{hydrated ? layoutVersion() : "…"}</Badge>
          </output>
        </Outcome>
      </div>

      <div className="divide-y divide-line">
        <Field
          label="An older release's data"
          hint={
            <Prose
              text={`Four values under \`${OLDER_RELEASE_PREFIX}\`, each left the way an earlier release would have.`}
            />
          }
        >
          <Button onClick={plant}>Plant it</Button>
          <Button onClick={clear}>Clear</Button>
        </Field>

        <Field
          label="Every key at once"
          hint="Brings forward, moves and repairs what it can, and reports the rest."
        >
          <Button tone="primary" onClick={migrate}>
            migrateSync()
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
