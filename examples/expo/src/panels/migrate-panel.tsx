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
import { Button } from "@expo/ui";
import { notifyStorageChanged, subscribeToStorage } from "@platform-storage/react";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { Badge } from "../components/badge";
import { Card } from "../components/card";
import { Control } from "../components/control";
import { Field } from "../components/field";
import { Outcome } from "../components/outcome";
import { Pending } from "../components/pending";
import { Explain, Prose } from "../components/prose";
import { usePalette } from "../hooks/use-palette";
import { plantValue } from "../store/raw";
import { older } from "../store/storages";
import { MONO, RADIUS } from "../theme";

/** What `storedVersion` answers for the layout, as text. */
async function layoutVersion(): Promise<string> {
  try {
    return versionLabel(await older.storedVersion("layout"));
  } catch (error) {
    return versionFailureLabel(error);
  }
}

export function MigratePanel() {
  const palette = usePalette();
  const [lines, setLines] = useState<ReadonlyArray<MigrationLine> | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [version, setVersion] = useState<string | undefined>();

  /* Asked again on every change announced for the storage, including the ones this card announces by hand. Only the latest answer is kept, since a change and the read it starts can overlap with the next. */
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
    const stop = subscribeToStorage(older, refresh);

    return () => {
      live = false;
      stop();
    };
  }, []);

  /* AsyncStorage reports no changes, and a migration announces none, so every action tells the app itself. */
  const run = (work: () => Promise<void>): void => {
    void work().then(
      () => {
        setProblem(undefined);
        notifyStorageChanged(older);
      },
      (error: unknown) => {
        setProblem(messageOf(error));
        notifyStorageChanged(older);
      },
    );
  };

  return (
    <Card
      title="Migrating everything up front"
      lead="Plant what an older release left behind, then bring every key up to date in one call."
      how={
        <>
          <Explain text="A read brings only the key it reads up to date, so a key nothing reads keeps its old shape and its old name. `migrate()` reads every key as `get` would, in one call to the device, and saves what each read would save, then says what it did." />
          {OLDER_RELEASE.map((planted) => (
            <Explain key={planted.key} text={`\`${planted.key}\`: ${planted.becomes}`} />
          ))}
          <Explain
            text={`Nothing is deleted or thrown for what it finds, whatever the invalid-data policy. The values live under \`${OLDER_RELEASE_PREFIX}\`, which no other card reads, so nothing brings them forward before the button does.`}
          />
        </>
      }
    >
      <View
        style={{
          backgroundColor: palette.inset,
          borderRadius: RADIUS.inset,
          gap: 6,
          marginBottom: 4,
          padding: 10,
        }}
      >
        <Outcome label='storedVersion("layout")'>
          {version === undefined ? (
            <Pending>reading…</Pending>
          ) : (
            <Badge tone="info">{version}</Badge>
          )}
        </Outcome>
      </View>

      <Field
        stacked
        label="An older release's data"
        hint={
          <Prose
            text={`Four values under \`${OLDER_RELEASE_PREFIX}\`, each left the way an earlier release would have.`}
            style={{ color: palette.soft, fontSize: 12, lineHeight: 17 }}
          />
        }
      >
        <Control>
          <Button
            variant="outlined"
            label="Plant it"
            onPress={() => run(() => plantOlderRelease(older, plantValue))}
          />
        </Control>
        <Control>
          <Button
            variant="outlined"
            label="Clear"
            onPress={() =>
              run(async () => {
                setLines(undefined);
                await older.clear();
              })
            }
          />
        </Control>
      </Field>

      <Field stacked label="Every key at once">
        <Control>
          <Button
            label="migrate()"
            onPress={() =>
              run(async () => {
                setLines(describeMigration(await older.migrate()));
              })
            }
          />
        </Control>
      </Field>

      {problem === undefined ? null : (
        <Text style={{ color: palette.danger, fontSize: 12 }}>{problem}</Text>
      )}

      {lines === undefined ? null : (
        <View style={{ gap: 6, marginTop: 8 }}>
          {lines.length === 0 ? (
            <Pending>Every key was empty, so there was nothing to do.</Pending>
          ) : (
            lines.map((line) => (
              <View
                key={line.key}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.inset,
                  borderRadius: RADIUS.inset,
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 8,
                  padding: 8,
                }}
              >
                <Text style={{ color: palette.fg, fontFamily: MONO, fontSize: 12 }}>
                  {line.key}
                </Text>
                <Badge tone={line.tone}>{line.status}</Badge>
                <Text
                  style={{ color: palette.soft, flexShrink: 1, fontFamily: MONO, fontSize: 11 }}
                >
                  {line.detail}
                </Text>
              </View>
            ))
          )}
        </View>
      )}
    </Card>
  );
}
