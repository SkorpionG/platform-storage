import { appSchema, DECLARED_DEFAULTS, OLDER_RELEASE_PREFIX, TOUR_PREFIX } from "@examples/schema";
import type { AppDefinition } from "@examples/schema";
import {
  createStorage,
  createWebExtensionStorage,
  webExtensionStorageAdapter,
} from "@platform-storage/webextension";
import type {
  JsonValue,
  PlatformStorage,
  PlatformStorageError,
  StorageAdapter,
} from "@platform-storage/webextension";
import { recordStorageError } from "@platform-storage/react";

let failures = 0;

/**
 * Every storage's `onError`: records into this page's log, and counts.
 *
 * The count is what lets a card say whether the read it just made was reported, without waiting for the log to render.
 */
function report(error: PlatformStorageError): void {
  failures += 1;
  recordStorageError(error);
}

/** How many failures every storage in this context has reported so far. */
export function failuresSoFar(): number {
  return failures;
}

/*
  Every storage here is a `PlatformStorage` rather than a `SyncPlatformStorage`. An extension area only ever answers later, so the adapter exposes no synchronous half and neither does anything built on it. That is the single largest difference from the web examples, and it reaches every panel.
*/

/** The default area, and the one all three contexts read. */
export const local: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "local",
  onError: report,
});

/** The same schema over the area the browser replicates between the user's signed-in profiles. Its quota is far smaller, which the quota panel is about. */
export const sync: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "sync",
  onError: report,
});

/** The same schema again, over an area emptied when the browser closes. Absent on Manifest V2 and before Chrome 102 or Firefox 115, where addressing it reports itself rather than crashing. */
export const session: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "session",
  onError: report,
});

/** The same `session` area, falling back to memory where it is absent, so a Manifest V2 build answers where `session` alone reports itself unavailable. Memory holds JSON values, as an area does. */
export const sessionOrMemory: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "session",
  fallback: "memory",
  onError: report,
});

/**
 * The same `local` area, read through a storage-level callback policy.
 *
 * A callback is the fourth thing `onInvalid` accepts, and it is declared here rather than per call because the storage-level layer is typed against `unknown`, so one function can serve every key. Per call the return is checked against the single key being read, which is stricter and the better choice when the key is known.
 */
export const localRecovering: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "local",
  onError: report,
  onInvalid: (context) => DECLARED_DEFAULTS[context.key],
});

/**
 * A storage whose backend is never there, for the panel showing what a missing extension API does.
 *
 * The web examples have to hand their adapter a `Storage` that throws on access to arrange this. Here the backend source is an ordinary option, so answering with nothing is all it takes, and it is the same path a content script without the `storage` permission would take.
 */
export const detached: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  storage: () => undefined,
  name: "storage.local (no extension API)",
  onError: report,
});

/** The quick tour's own storage over `local`, inside a prefix of its own so that planting and clearing never touch a value another card shows. */
export const tour: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "local",
  prefix: TOUR_PREFIX,
  onError: report,
});

/** What an older release left behind in `local`, inside a prefix of its own, so nothing on the page reads it before `migrate` does. */
export const older: PlatformStorage<AppDefinition> = createWebExtensionStorage({
  schema: appSchema,
  area: "local",
  prefix: OLDER_RELEASE_PREFIX,
  onError: report,
});

/** How many calls the counted `sync` storage below has made to its area, for the batch panel to show. */
export const areaCalls = { count: 0 };

/* Every read, write and removal is counted, so a read one key at a time and a read of every key at once can be compared by how often each crossed into the browser. */
function tally<Value>(call: () => Promise<Value>): Promise<Value> {
  areaCalls.count += 1;

  return call();
}

function counted(adapter: StorageAdapter<JsonValue>): StorageAdapter<JsonValue> {
  const { getMany, setMany, removeMany, clear } = adapter;

  return {
    ...adapter,
    get: (key) => tally(() => adapter.get(key)),
    set: (key, value) => tally(() => adapter.set(key, value)),
    remove: (key) => tally(() => adapter.remove(key)),
    ...(getMany === undefined
      ? {}
      : { getMany: (keys) => tally(() => getMany.call(adapter, keys)) }),
    ...(setMany === undefined
      ? {}
      : { setMany: (entries) => tally(() => setMany.call(adapter, entries)) }),
    ...(removeMany === undefined
      ? {}
      : { removeMany: (keys) => tally(() => removeMany.call(adapter, keys)) }),
    ...(clear === undefined ? {} : { clear: () => tally(() => clear.call(adapter)) }),
  };
}

/** The `sync` area again, through an adapter that counts its calls. `sync` is where batching pays off, since the browser limits how often it may be written. */
export const countedSync: PlatformStorage<AppDefinition> = createStorage({
  schema: appSchema,
  adapter: counted(webExtensionStorageAdapter({ area: "sync" })),
  onError: report,
});
