import { isPlatformStorageError, MIGRATE_STATUS } from "@platform-storage/core";
import type {
  JsonValue,
  MaybePromise,
  MigrateOutcome,
  MigrateStatus,
  PlatformStorage,
} from "@platform-storage/core";

import { appSchema } from "./schema";
import type { AppDefinition, AppKey } from "./schema";

/**
 * The prefix every app builds its migration storage under.
 *
 * What is planted there has to stay old until `migrate` reaches it, and a value hook reading the same name would bring it forward first. Nothing else on any page reads under this prefix.
 */
export const OLDER_RELEASE_PREFIX = "older:";

/** One value an older release of the app left behind. */
export interface OlderValue {
  readonly key: AppKey;
  /** The name it was left under, before the prefix: the key's own, or one it used to be stored under. */
  readonly name: string;
  readonly value: JsonValue;
  /** What `migrate` makes of it, with backticks marking code. */
  readonly becomes: string;
}

/**
 * What an older release left behind, one value for each thing `migrate` can do with what it finds.
 *
 * Every value is one JSON can carry, so an extension area, which stores values rather than text, holds exactly what the other platforms do.
 */
export const OLDER_RELEASE: ReadonlyArray<OlderValue> = [
  {
    key: "layout",
    name: appSchema.physicalKeys.layout,
    value: { compact: true },
    becomes: "Stored with no envelope, so version 1. Brought forward to version 2, in place.",
  },
  {
    key: "user",
    name: appSchema.definition.user.readFrom[0],
    value: { id: "u1", name: "Ada" },
    becomes: "Under the name in its `readFrom`. Moved to its current name, `app:user`.",
  },
  {
    key: "accent",
    name: appSchema.physicalKeys.accent,
    value: "GREEN",
    becomes: "Refused by the schema. Its `recover` lowercases it, and the repair is saved.",
  },
  {
    key: "theme",
    name: appSchema.physicalKeys.theme,
    value: "purple",
    becomes: "Refused, with nothing to repair it. Reported, and left exactly as it was.",
  },
];

/**
 * Empties the migration storage, then writes everything an older release left behind under {@link OLDER_RELEASE_PREFIX}, through the platform's own writer, past the library.
 *
 * Emptied first because a migration moves the user to its current name, and a current name holding a value is read before any old one: planted beside it, the old name would show nothing to move.
 *
 * @param older - The storage under the prefix, which every app builds over its own backend.
 * @param plant - Writes one value under one stored name, as the platform's backend holds it.
 */
export async function plantOlderRelease(
  older: Pick<PlatformStorage<AppDefinition>, "clear">,
  plant: (name: string, value: JsonValue) => MaybePromise<void>,
): Promise<void> {
  await older.clear();
  await Promise.all(
    OLDER_RELEASE.map(({ name, value }) => plant(`${OLDER_RELEASE_PREFIX}${name}`, value)),
  );
}

/** How a status is shown, in the tones every app's badge knows. */
export type ReportTone = "neutral" | "info" | "success" | "warning" | "danger";

/** One key's line in a migration report, ready to render. */
export interface MigrationLine {
  readonly key: string;
  readonly status: MigrateStatus;
  readonly tone: ReportTone;
  /** What happened, in a few words. */
  readonly detail: string;
}

const TONES: { readonly [Status in MigrateStatus]: ReportTone } = {
  [MIGRATE_STATUS.Current]: "neutral",
  [MIGRATE_STATUS.Missing]: "neutral",
  [MIGRATE_STATUS.Migrated]: "success",
  [MIGRATE_STATUS.Moved]: "success",
  [MIGRATE_STATUS.Recovered]: "info",
  [MIGRATE_STATUS.Failed]: "danger",
};

function detailOf(outcome: MigrateOutcome): string {
  switch (outcome.status) {
    case MIGRATE_STATUS.Migrated: {
      const moved = outcome.movedFrom === undefined ? "" : `, from ${outcome.movedFrom}`;

      return `version ${String(outcome.from)} → ${String(outcome.to)}${moved}`;
    }
    case MIGRATE_STATUS.Moved:
      return `from ${outcome.from}`;
    case MIGRATE_STATUS.Recovered:
      return outcome.movedFrom === undefined ? "repaired and saved" : `from ${outcome.movedFrom}`;
    case MIGRATE_STATUS.Failed:
      return `${outcome.error.code}, left as it was`;
    default:
      return "nothing to do";
  }
}

/**
 * A report as lines to render, keeping only keys that held something, since an empty key has nothing to show.
 *
 * A value moved under its current name whose old names the backend would not all remove is a warning rather than a success: it is safe, but something is left under an old name.
 */
export function describeMigration(
  report: Readonly<Record<string, MigrateOutcome>>,
): ReadonlyArray<MigrationLine> {
  return Object.entries(report)
    .filter(([, outcome]) => outcome.status !== MIGRATE_STATUS.Missing)
    .map(([key, outcome]) => {
      const kept = "cleanupError" in outcome ? outcome.cleanupError : undefined;

      return {
        key,
        status: outcome.status,
        tone: kept === undefined ? TONES[outcome.status] : "warning",
        detail:
          kept === undefined
            ? detailOf(outcome)
            : `${detailOf(outcome)}, ${kept.physicalKey ?? "an old name"} left (${kept.code})`,
      };
    });
}

/** What `storedVersion` answered, as a card shows it. */
export function versionLabel(version: number | undefined): string {
  return version === undefined ? "nothing stored" : String(version);
}

/** Why `storedVersion` could not answer, short enough for a badge: the library's code, or one word for anything else. */
export function versionFailureLabel(error: unknown): string {
  return isPlatformStorageError(error) ? error.code : "unreadable";
}
