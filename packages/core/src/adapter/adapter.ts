import type { Serializer } from "../serializer/serializer";

/**
 * One change a backend reported.
 *
 * A change with no `key` means anything may have moved and nothing says what, which is what the web `storage` event reports for a `clear()` in another tab.
 */
export type AdapterChange<Wire> =
  | {
      readonly key: string;
      readonly oldValue: Wire | undefined;
      readonly newValue: Wire | undefined;
    }
  | { readonly key: undefined };

/** A live connection to a backend's change feed. */
export interface AdapterSubscription {
  stop(): void;
  /** Whether the feed includes writes made through this adapter. Where it does not, a storage announces its own. */
  readonly reportsOwnWrites: boolean;
}

/**
 * What a storage backend has to provide.
 *
 * Deliberately small, and deliberately keyed by string rather than by index: positional enumeration is a web `Storage` idea that no other backend has. A missing value is `undefined`, never `null`, because a schema may legitimately store `null`.
 *
 * The wire type travels with the adapter, alongside the serializer that produces it, because backends disagree about what they can hold.
 */
export interface StorageAdapter<Wire = unknown> {
  /** Identifies the adapter in error messages. */
  readonly name: string;
  readonly serializer: Serializer<Wire>;

  get(key: string): Promise<Wire | undefined>;
  set(key: string, value: Wire): Promise<void>;
  remove(key: string): Promise<void>;

  /**
   * Optional: reads several names in one call, answering only those that hold something.
   *
   * For a backend where each call is expensive, such as an extension's rate-limited `sync` area or AsyncStorage's native bridge. Without it the engine asks for each name in turn.
   */
  getMany?(keys: ReadonlyArray<string>): Promise<ReadonlyMap<string, Wire>>;
  /** Optional: writes several names in one call. Without it the engine writes each in turn. */
  setMany?(entries: ReadonlyMap<string, Wire>): Promise<void>;
  /** Optional: removes several names in one call. Without it the engine removes each in turn. */
  removeMany?(keys: ReadonlyArray<string>): Promise<void>;

  /** Optional: the engine falls back to a `get` when a backend has no cheaper existence check. */
  has?(key: string): Promise<boolean>;

  /** Optional: a cheap probe used to choose between adapters, never to decide whether an operation succeeded. */
  isAvailable?(): boolean;

  /**
   * Optional: every name the backend holds, including those no schema declares. Only some backends can answer.
   *
   * Called on the adapter rather than through a storage, so a failure arrives as the backend reported it and `onError` does not hear about it.
   */
  keys?(): Promise<ReadonlyArray<string>>;

  /**
   * Optional: removes everything the backend holds in one call, data other code owns included.
   *
   * What `clear("everything")` uses where it is offered, so nothing written between a listing and a removal survives. Without it that target lists through `keys` and removes what it found.
   */
  clear?(): Promise<void>;

  /**
   * Optional: follows changes the backend can report, including those to names no schema declares.
   *
   * Connects synchronously, because a Manifest V3 service worker only wakes for listeners registered in its first turn. A backend that cannot be reached answers with a subscription that reports nothing rather than throwing.
   */
  subscribe?(listener: (change: AdapterChange<Wire>) => void): AdapterSubscription;
}

/**
 * A backend that can also answer immediately.
 *
 * Implementing this is what unlocks `getSync` and its siblings on the storage built over it, which is what makes an SSR-safe first render possible without a loading state. Backends that cannot answer immediately simply do not implement it, and the synchronous methods are then absent from the type.
 */
export interface SyncStorageAdapter<Wire = unknown> extends StorageAdapter<Wire> {
  getSync(key: string): Wire | undefined;
  setSync(key: string, value: Wire): void;
  removeSync(key: string): void;
  getManySync?(keys: ReadonlyArray<string>): ReadonlyMap<string, Wire>;
  setManySync?(entries: ReadonlyMap<string, Wire>): void;
  removeManySync?(keys: ReadonlyArray<string>): void;
  hasSync?(key: string): boolean;
  keysSync?(): ReadonlyArray<string>;
  clearSync?(): void;
}

/** The wire type an adapter transports. */
export type WireOf<Adapter> = Adapter extends StorageAdapter<infer Wire> ? Wire : never;

/**
 * Whether an adapter can answer immediately, and so can back the synchronous half of the API.
 *
 * Narrows the adapter, so the synchronous methods are reachable inside the branch.
 *
 * @param adapter - Any adapter.
 * @returns `true` when it implements `getSync`, `setSync` and `removeSync`.
 * @example
 * ```ts
 * if (isSyncStorageAdapter(adapter)) {
 *   const raw = adapter.getSync("theme");
 * }
 * ```
 */
export function isSyncStorageAdapter<Wire>(
  adapter: StorageAdapter<Wire>,
): adapter is SyncStorageAdapter<Wire> {
  return (
    "getSync" in adapter &&
    typeof adapter.getSync === "function" &&
    "setSync" in adapter &&
    typeof adapter.setSync === "function" &&
    "removeSync" in adapter &&
    typeof adapter.removeSync === "function"
  );
}

/** What an author of a synchronous adapter writes. The asynchronous half is derived from it. */
export interface SyncAdapterDefinition<Wire> {
  readonly name: string;
  readonly serializer: Serializer<Wire>;
  getSync(key: string): Wire | undefined;
  setSync(key: string, value: Wire): void;
  removeSync(key: string): void;
  getManySync?(keys: ReadonlyArray<string>): ReadonlyMap<string, Wire>;
  setManySync?(entries: ReadonlyMap<string, Wire>): void;
  removeManySync?(keys: ReadonlyArray<string>): void;
  hasSync?(key: string): boolean;
  isAvailable?(): boolean;
  keysSync?(): ReadonlyArray<string>;
  clearSync?(): void;
  subscribe?(listener: (change: AdapterChange<Wire>) => void): AdapterSubscription;
}

/**
 * Builds a full adapter from its synchronous half, so each operation is written once.
 *
 * The generated asynchronous methods start from a resolved promise, which turns a synchronous throw into a rejection: a caller awaiting `get` should never have to also wrap it in `try`.
 *
 * Every method is called on the definition, so one written with method syntax can reach the others through `this`.
 *
 * @param definition - The synchronous operations, the adapter's name, and the serializer it transports through. `getManySync`, `setManySync`, `removeManySync`, `hasSync`, `isAvailable`, `keysSync`, `clearSync` and `subscribe` are optional.
 * @returns An adapter carrying both halves, ready for `createStorage`.
 * @example
 * ```ts
 * const adapter = defineSyncAdapter({
 *   name: "memory",
 *   serializer: jsonSerializer,
 *   getSync: (key) => store.get(key),
 *   setSync: (key, value) => void store.set(key, value),
 *   removeSync: (key) => void store.delete(key),
 * });
 * ```
 */
export function defineSyncAdapter<Wire>(
  definition: SyncAdapterDefinition<Wire>,
): SyncStorageAdapter<Wire> {
  const {
    getManySync,
    setManySync,
    removeManySync,
    hasSync,
    isAvailable,
    keysSync,
    clearSync,
    subscribe,
  } = definition;

  return {
    name: definition.name,
    serializer: definition.serializer,

    getSync: (key) => definition.getSync(key),
    setSync: (key, value): void => {
      definition.setSync(key, value);
    },
    removeSync: (key): void => {
      definition.removeSync(key);
    },

    get: (key) => Promise.resolve().then(() => definition.getSync(key)),
    set: (key, value) =>
      Promise.resolve().then(() => {
        definition.setSync(key, value);
      }),
    remove: (key) =>
      Promise.resolve().then(() => {
        definition.removeSync(key);
      }),

    ...(getManySync === undefined
      ? {}
      : {
          getManySync: (keys: ReadonlyArray<string>) => getManySync.call(definition, keys),
          getMany: (keys: ReadonlyArray<string>) =>
            Promise.resolve().then(() => getManySync.call(definition, keys)),
        }),
    ...(setManySync === undefined
      ? {}
      : {
          setManySync: (entries: ReadonlyMap<string, Wire>): void => {
            setManySync.call(definition, entries);
          },
          setMany: (entries: ReadonlyMap<string, Wire>) =>
            Promise.resolve().then(() => {
              setManySync.call(definition, entries);
            }),
        }),
    ...(removeManySync === undefined
      ? {}
      : {
          removeManySync: (keys: ReadonlyArray<string>): void => {
            removeManySync.call(definition, keys);
          },
          removeMany: (keys: ReadonlyArray<string>) =>
            Promise.resolve().then(() => {
              removeManySync.call(definition, keys);
            }),
        }),
    ...(hasSync === undefined
      ? {}
      : {
          hasSync: (key: string) => hasSync.call(definition, key),
          has: (key: string) => Promise.resolve().then(() => hasSync.call(definition, key)),
        }),
    ...(isAvailable === undefined ? {} : { isAvailable: () => isAvailable.call(definition) }),
    ...(keysSync === undefined
      ? {}
      : {
          keysSync: () => keysSync.call(definition),
          keys: () => Promise.resolve().then(() => keysSync.call(definition)),
        }),
    ...(clearSync === undefined
      ? {}
      : {
          clearSync: (): void => {
            clearSync.call(definition);
          },
          clear: () =>
            Promise.resolve().then(() => {
              clearSync.call(definition);
            }),
        }),
    ...(subscribe === undefined
      ? {}
      : { subscribe: (listener) => subscribe.call(definition, listener) }),
  };
}
