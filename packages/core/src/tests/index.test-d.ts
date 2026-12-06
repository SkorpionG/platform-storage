import { describe, expectTypeOf, it } from "vitest";

import {
  CLEAR_TARGET,
  createStorage,
  defineKey,
  defineStorageSchema,
  defineVersions,
  DEFAULT_INVALID_POLICY,
  hasFallback,
  INVALID_POLICY,
  isPlatformStorageError,
  isStorageSchema,
  isSyncStorageAdapter,
  jsonSerializer,
  memoryAdapter,
  MIGRATE_STATUS,
  migrateValue,
  passthroughSerializer,
  STORAGE_ERROR_CODE,
  STORAGE_OPERATION,
  withFallback,
} from "../index";
import type {
  ClearTarget,
  FallbackOption,
  ClearTargets,
  InvalidPolicy,
  JsonValue,
  KeyDefinition,
  MigrateOutcome,
  MigrateReport,
  MigrateStatus,
  StorageAdapter,
  Serializer,
  StorageErrorCode,
  StorageOperation,
  SyncAdapterDefinition,
  SyncPlatformStorage,
  SyncStorageAdapter,
  VersionChain,
  VersionedKeyOf,
} from "../index";
import { themeSchema } from "../../tests/fixtures/schemas";

const schema = defineStorageSchema({ theme: defineKey(themeSchema, { default: "light" }) });

describe("@platform-storage/core entry point", () => {
  it("publishes the serializers with the wire type each transports", () => {
    expectTypeOf(jsonSerializer).toEqualTypeOf<Serializer<string>>();
    expectTypeOf(passthroughSerializer).toEqualTypeOf<Serializer<JsonValue>>();
  });

  it("publishes defineVersions, whose chain is a key definition", () => {
    expectTypeOf(defineVersions(themeSchema)).toEqualTypeOf<VersionChain<typeof themeSchema>>();
    expectTypeOf(defineVersions(themeSchema)).toExtend<KeyDefinition>();
  });

  it("publishes the guards as type predicates, so a caught value narrows", () => {
    const caught: unknown = undefined;

    if (isPlatformStorageError(caught)) expectTypeOf(caught.code).toEqualTypeOf<StorageErrorCode>();
    if (isStorageSchema(caught)) expectTypeOf(caught.keys).toExtend<ReadonlyArray<string>>();
  });

  /* Each constant is published as a value and its union as a type. Reading the values back proves both halves arrived and that every member of the constant is a member of the union. */
  it("derives every union from the constant it is declared with, so the two cannot drift", () => {
    expectTypeOf(Object.values(STORAGE_ERROR_CODE)).toEqualTypeOf<Array<StorageErrorCode>>();
    expectTypeOf(Object.values(STORAGE_OPERATION)).toEqualTypeOf<Array<StorageOperation>>();
    expectTypeOf(Object.values(INVALID_POLICY)).toEqualTypeOf<Array<InvalidPolicy>>();
    expectTypeOf(Object.values(CLEAR_TARGET)).toEqualTypeOf<Array<ClearTarget>>();
    expectTypeOf(Object.values(MIGRATE_STATUS)).toEqualTypeOf<Array<MigrateStatus>>();
    expectTypeOf(DEFAULT_INVALID_POLICY).toEqualTypeOf<InvalidPolicy>();
  });

  it("builds a storage whose keys and values come from the schema alone", () => {
    const storage = createStorage({ schema, adapter: memoryAdapter() });

    expectTypeOf(storage).toEqualTypeOf<SyncPlatformStorage<typeof schema.definition>>();
    expectTypeOf(storage.getSync("theme")).toEqualTypeOf<"light" | "dark">();
    // @ts-expect-error - "nope" is not one of the declared keys
    void storage.get("nope");
  });

  it("publishes migrating up front: the method, its report and the standalone runner", () => {
    const versioned = defineStorageSchema({
      layout: defineVersions(themeSchema),
      theme: { schema: themeSchema },
    });
    const storage = createStorage({ schema: versioned, adapter: memoryAdapter() });

    expectTypeOf(storage.migrate({ keys: ["layout"] })).toEqualTypeOf<
      Promise<MigrateReport<"layout">>
    >();
    expectTypeOf<MigrateReport<"layout">["layout"]>().toEqualTypeOf<MigrateOutcome>();
    expectTypeOf<VersionedKeyOf<typeof versioned.definition>>().toEqualTypeOf<"layout">();
    expectTypeOf(migrateValue(versioned, "layout", "dark")).toEqualTypeOf<
      Promise<"light" | "dark">
    >();
  });

  it("accepts one clear target, or a list that leaves out everything", () => {
    expectTypeOf<"everything">().toExtend<ClearTargets>();
    expectTypeOf<ReadonlyArray<"readFrom" | "unprefixed">>().toExtend<ClearTargets>();
    expectTypeOf<Array<"declared" | "undeclared">>().toExtend<ClearTargets>();
    expectTypeOf<Array<"everything">>().not.toExtend<ClearTargets>();
    expectTypeOf<Array<"declared" | "everything">>().not.toExtend<ClearTargets>();
    expectTypeOf<"nothing">().not.toExtend<ClearTargets>();
  });

  it("narrows an adapter to its synchronous form, which is what unlocks the synchronous half", () => {
    const adapter = memoryAdapter();

    if (isSyncStorageAdapter(adapter)) expectTypeOf(adapter.getSync).toBeFunction();
  });
});

describe("what the entry point deliberately withholds", () => {
  /*
    The pipeline stages, the adapter-call wrapper and the `MaybePromise` helpers are the engine's own vocabulary. Publishing them would freeze the internals into the contract, and nothing outside needs them to write an adapter or a schema.
  */
  it("keeps the engine internals unpublished", async () => {
    const entry = await import("../index");

    expectTypeOf(entry).not.toHaveProperty("callAdapter");
    expectTypeOf(entry).not.toHaveProperty("chain");
    expectTypeOf(entry).not.toHaveProperty("expectSync");
    expectTypeOf(entry).not.toHaveProperty("isPromiseLike");
    expectTypeOf(entry).not.toHaveProperty("deserializeWire");
    expectTypeOf(entry).not.toHaveProperty("serializeValue");
    expectTypeOf(entry).not.toHaveProperty("validateValue");
    expectTypeOf(entry).not.toHaveProperty("resolveMissing");
    expectTypeOf(entry).not.toHaveProperty("createAsyncIo");
    expectTypeOf(entry).not.toHaveProperty("createSyncIo");
    expectTypeOf(entry).not.toHaveProperty("applyInvalidPolicy");
    expectTypeOf(entry).not.toHaveProperty("resolveOnInvalid");
    expectTypeOf(entry).not.toHaveProperty("createWriteQueue");
    expectTypeOf(entry).not.toHaveProperty("createWatchers");
    expectTypeOf(entry).not.toHaveProperty("decodeWire");
    expectTypeOf(entry).not.toHaveProperty("isSameWire");
    expectTypeOf(entry).not.toHaveProperty("copyValue");
    expectTypeOf(entry).not.toHaveProperty("wrapEnvelope");
    expectTypeOf(entry).not.toHaveProperty("unwrapStored");
    expectTypeOf(entry).not.toHaveProperty("resolveStoredNames");
    expectTypeOf(entry).not.toHaveProperty("checkStoredNames");
    expectTypeOf(entry).not.toHaveProperty("readClearTargets");
    expectTypeOf(entry).not.toHaveProperty("planClear");
    expectTypeOf(entry).not.toHaveProperty("decodeStored");
    expectTypeOf(entry).not.toHaveProperty("catchFailure");
    expectTypeOf(entry).not.toHaveProperty("unversionedKey");
  });
});

describe("the adapter additions", () => {
  it("types what memory holds after its serializer", () => {
    expectTypeOf(memoryAdapter({ serializer: passthroughSerializer }).entries).toEqualTypeOf<
      ReadonlyMap<string, JsonValue>
    >();
    expectTypeOf(memoryAdapter().entries).toEqualTypeOf<ReadonlyMap<string, string>>();
  });

  it("refuses a memory adapter holding anything but text with no serializer", () => {
    // @ts-expect-error Only the JSON text form is available without a serializer.
    memoryAdapter({ initial: { a: 1 } });
  });

  it("makes listing optional on the adapter contract", () => {
    expectTypeOf<StorageAdapter["keys"]>().toEqualTypeOf<
      (() => Promise<ReadonlyArray<string>>) | undefined
    >();
  });

  it("makes an adapter's own clear optional, on both halves", () => {
    expectTypeOf<StorageAdapter["clear"]>().toEqualTypeOf<(() => Promise<void>) | undefined>();
    expectTypeOf<SyncStorageAdapter["clearSync"]>().toEqualTypeOf<(() => void) | undefined>();
    expectTypeOf<SyncAdapterDefinition<string>["clearSync"]>().toEqualTypeOf<
      (() => void) | undefined
    >();
  });

  it("publishes the fallback option and the guard that reaches a pairing's choice", () => {
    expectTypeOf<FallbackOption<string>>().toEqualTypeOf<StorageAdapter<string> | "memory">();
    expectTypeOf(hasFallback).toBeFunction();
  });

  it("says withFallback can report which half it chose", () => {
    expectTypeOf(withFallback(memoryAdapter(), memoryAdapter()).chosen()).toEqualTypeOf<
      "primary" | "fallback" | undefined
    >();
  });
});
