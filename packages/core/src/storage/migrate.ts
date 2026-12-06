import { StorageSchemaError, UnknownStorageKeyError } from "../errors/errors";
import type { PlatformStorageError, StorageAdapterError } from "../errors/errors";
import type { SetValue, VersionedKeyOf } from "../schema/key-definition";
import { definitionOf } from "../schema/storage-schema";
import type { StorageSchema, StorageSchemaDefinition } from "../schema/storage-schema";
import { decodeStored } from "./pipeline";

/**
 * What `migrate` found for one key, and did about it.
 *
 * - `"current"`: nothing to bring forward, or a write replaced the stored data first and wins.
 * - `"missing"`: nothing stored.
 * - `"migrated"`: brought forward from an older version and saved.
 * - `"moved"`: found under a name the key used to be stored under, and moved to its current one.
 * - `"recovered"`: repaired by the key's `recover` and saved.
 * - `"failed"`: left as it was, with the reason.
 */
export const MIGRATE_STATUS = {
  Current: "current",
  Missing: "missing",
  Migrated: "migrated",
  Moved: "moved",
  Recovered: "recovered",
  Failed: "failed",
} as const;

/** Any one of the statuses in {@link MIGRATE_STATUS}. */
export type MigrateStatus = (typeof MIGRATE_STATUS)[keyof typeof MIGRATE_STATUS];

/**
 * One key's line in what `migrate` answers with.
 *
 * `migrated` names the version it was stored at and the one it holds now. `moved` names where it was found, and so do `migrated` and `recovered` through `movedFrom` where they found the value under an old name. `failed` carries the error, which `onError` has also been told: data that does not validate, data from a newer release, a step that failed, or a save the backend refused.
 *
 * A value taken from an old name is written under its current one before every old name is removed, so a removal the backend refuses costs nothing but what it leaves behind. Those three lines then carry the refusal as `cleanupError`, which says the old names were not all removed: `from` or `movedFrom` names where the value was found, and the error's `physicalKey` names the removal that was refused, which can be a different old name. It always names the adapter, the `remove` operation and that name: it is the adapter's own error where that already says as much, and otherwise one wrapping whatever the adapter raised, kept as its `cause`. The value is safe under its current name, and whatever is left under an old name stays until `clear("readFrom")` or `clear("unprefixed")` removes it. A later `migrate` finds the current name first and reports it `current`.
 */
export type MigrateOutcome =
  | { readonly status: typeof MIGRATE_STATUS.Current | typeof MIGRATE_STATUS.Missing }
  | {
      readonly status: typeof MIGRATE_STATUS.Migrated;
      readonly from: number;
      readonly to: number;
      readonly movedFrom?: string | undefined;
      readonly cleanupError?: StorageAdapterError | undefined;
    }
  | {
      readonly status: typeof MIGRATE_STATUS.Moved;
      readonly from: string;
      readonly cleanupError?: StorageAdapterError | undefined;
    }
  | {
      readonly status: typeof MIGRATE_STATUS.Recovered;
      readonly movedFrom?: string | undefined;
      readonly cleanupError?: StorageAdapterError | undefined;
    }
  | { readonly status: typeof MIGRATE_STATUS.Failed; readonly error: PlatformStorageError };

/** Refuses a version question about a key that has no versions, naming what was asked. */
export function unversionedKey(key: string, asked: string): StorageSchemaError {
  return new StorageSchemaError(
    `\`${asked}\` works with a key's versions, and "${key}" does not declare any. Declare it with \`defineVersions\`.`,
  );
}

/**
 * Brings a stored value of a versioned key forward to its latest version, with no storage involved.
 *
 * For testing a key's steps against fixtures. It runs exactly what a read runs over what it found, each step validated before the next, and nothing else: no `recover`, no invalid-data policy and no default, so a fixture that cannot be carried says why instead of being replaced.
 *
 * @param schema - The storage schema declaring the key.
 * @param key - A key declared with `defineVersions`.
 * @param stored - What the key holds once deserialized: an envelope such as `{ v: 1, d: value }`, or a bare value, which counts as version 1.
 * @returns The value at the latest version.
 * @throws {StorageValidationError} If the value does not match the version it claims.
 * @throws {StorageMigrationError} If a step throws, or its result does not match the version it produces.
 * @throws {UnknownStorageVersionError} If the value claims a version newer than the latest declared.
 * @throws {StorageSchemaError} If the key does not declare versions. An undeclared key throws `UnknownStorageKeyError`.
 * @example
 * ```ts
 * const layout = await migrateValue(schema, "layout", { v: 1, d: { compact: true } });
 * ```
 */
export function migrateValue<
  Definition extends StorageSchemaDefinition,
  Key extends VersionedKeyOf<Definition>,
>(
  schema: StorageSchema<Definition>,
  key: Key,
  stored: unknown,
): Promise<SetValue<Definition[Key]>> {
  return Promise.resolve().then(async () => {
    const definition = definitionOf(schema, key);

    if (definition === undefined) throw new UnknownStorageKeyError({ key, knownKeys: schema.keys });

    if (definition.versions === undefined) throw unversionedKey(key, "migrateValue");

    const decoded = await decodeStored(
      { key, physicalKey: schema.physicalKeys[key], definition },
      stored,
      "async",
    );

    if (decoded.kind !== "valid") throw decoded.error;

    return decoded.value as SetValue<Definition[Key]>;
  });
}
