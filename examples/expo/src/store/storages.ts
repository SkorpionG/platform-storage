import { appSchema, DECLARED_DEFAULTS, OLDER_RELEASE_PREFIX, TOUR_PREFIX } from "@examples/schema";
import type { AppDefinition } from "@examples/schema";
import { recordStorageError } from "@platform-storage/react";
import { createReactNativeStorage } from "@platform-storage/react-native";
import type {
  AsyncStorageLike,
  PlatformStorage,
  PlatformStorageError,
} from "@platform-storage/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

let failures = 0;

/**
 * Every storage's `onError`: records into the shared log, and counts.
 *
 * The count is what lets a card say whether the read it just made was reported, without waiting for the log to render.
 */
function report(error: PlatformStorageError): void {
  failures += 1;
  recordStorageError(error);
}

/** How many failures every storage in this app has reported so far. */
export function failuresSoFar(): number {
  return failures;
}

/*
  Every storage here is a `PlatformStorage` rather than a `SyncPlatformStorage`. AsyncStorage only ever answers later, so the adapter exposes no synchronous half and neither does anything built on it. That is the single largest difference from the web examples, and it reaches every panel.

  Note what is missing: there is no resolution step. The extension package looks for `browser` and then `chrome` on every operation, because an extension API may not have arrived yet. Here the instance is an argument, which is why this library imports no native module and stays loadable under a test runner.
*/

/** The one the whole app reads. */
export const local: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: AsyncStorage,
  onError: report,
});

/**
 * The same device storage, read through a storage-level callback policy.
 *
 * A callback is the fourth thing `onInvalid` accepts, and it is declared here rather than per call because the storage-level layer is typed against `unknown`, so one function can serve every key. Per call the return is checked against the single key being read, which is stricter and the better choice when the key is known.
 */
export const recovering: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: AsyncStorage,
  onError: report,
  onInvalid: (context) => DECLARED_DEFAULTS[context.key],
});

/** A device whose storage refuses every call, which is what the native module does when the disk is full or the database will not open. Shaped after the `rejectingAsyncStorage` fake the package's own tests use. */
const refusing: AsyncStorageLike = {
  getItem: () => Promise.reject(new Error("the device refused to read")),
  setItem: () => Promise.reject(new Error("the device refused to write")),
  removeItem: () => Promise.reject(new Error("the device refused to remove")),
};

/**
 * A storage over that refusal, for the panel showing what a failing backend does.
 *
 * Anything it rejects with reaches the caller as `StorageAdapterError` carrying the original as its `cause`, never softened into a fallback: the invalid-data policy governs data that parsed and failed validation, not a backend that would not answer.
 */
export const failing: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: refusing,
  name: "AsyncStorage (refusing)",
  onError: report,
});

/**
 * A storage handed no instance at all, as on Expo's web build where the native module is missing, falling back to memory.
 *
 * `asyncStorage` is still written down, so leaving the device out is a decision rather than an omission. Without the fallback every operation would report `StorageUnavailableError`.
 */
export const withoutDevice: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: null,
  fallback: "memory",
  onError: report,
});

/** The quick tour's own storage over the same device, inside a prefix of its own so that planting and clearing never touch a value another card shows. */
export const tour: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: AsyncStorage,
  prefix: TOUR_PREFIX,
  onError: report,
});

/** What an older release left behind on the device, inside a prefix of its own, so nothing in the app reads it before `migrate` does. */
export const older: PlatformStorage<AppDefinition> = createReactNativeStorage({
  schema: appSchema,
  asyncStorage: AsyncStorage,
  prefix: OLDER_RELEASE_PREFIX,
  onError: report,
});
