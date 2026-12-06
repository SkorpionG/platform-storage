import * as z from "zod";
import { describe, expectTypeOf, it } from "vitest";

import {
  createStorage,
  defineKey,
  defineStorageSchema,
  defineVersions,
  memoryAdapter,
  migrateValue,
} from "../src/index";
import type {
  MigrateOutcome,
  MigrateReport,
  PlatformStorageError,
  StorageSchemaDefinition,
  VersionedKeyOf,
} from "../src/index";
import { asyncOnlyAdapter } from "./fakes/adapters";
import { themeSchema } from "./fixtures/schemas";

const layout = defineVersions(z.object({ compact: z.boolean() })).next(
  z.object({ density: z.enum(["compact", "comfortable"]) }),
  (previous) => ({ density: previous.compact ? "compact" : "comfortable" }),
);

const schema = defineStorageSchema({
  layout,
  finished: layout.options({ key: "app:layout" }),
  theme: { schema: themeSchema },
  accent: defineKey(themeSchema, { default: "light" }),
});

type Definition = typeof schema.definition;

const storage = createStorage({ schema, adapter: memoryAdapter() });

describe("VersionedKeyOf", () => {
  it("takes the keys declared with defineVersions, finished with options or not", () => {
    expectTypeOf<VersionedKeyOf<Definition>>().toEqualTypeOf<"layout" | "finished">();
  });

  it("takes none from a definition that only says a key might have versions", () => {
    expectTypeOf<VersionedKeyOf<StorageSchemaDefinition>>().toBeNever();
  });
});

describe("migrate", () => {
  it("answers for every key when given none", () => {
    expectTypeOf(storage.migrate()).toEqualTypeOf<
      Promise<MigrateReport<"layout" | "finished" | "theme" | "accent">>
    >();
  });

  it("answers only for the keys it is given", async () => {
    const report = await storage.migrate({ keys: ["layout", "theme"] });

    expectTypeOf(report).toEqualTypeOf<MigrateReport<"layout" | "theme">>();
    // @ts-expect-error - "accent" was not asked about
    void report.accent;
  });

  it("refuses a key the schema does not declare", () => {
    // @ts-expect-error - "nope" is not one of the declared keys
    void storage.migrate({ keys: ["nope"] });
  });

  it("narrows each line by its status", () => {
    const outcome = {} as MigrateOutcome;

    if (outcome.status === "migrated") {
      expectTypeOf(outcome.from).toEqualTypeOf<number>();
      expectTypeOf(outcome.to).toEqualTypeOf<number>();
      expectTypeOf(outcome.movedFrom).toEqualTypeOf<string | undefined>();
    }

    if (outcome.status === "moved") {
      expectTypeOf(outcome.from).toEqualTypeOf<string>();
      expectTypeOf(outcome.cleanupError?.physicalKey).toEqualTypeOf<string | undefined>();
    }
    if (outcome.status === "failed")
      expectTypeOf(outcome.error).toEqualTypeOf<PlatformStorageError>();
  });

  it("answers without waiting only where the storage can", () => {
    expectTypeOf(storage.migrateSync({ keys: ["layout"] })).toEqualTypeOf<
      MigrateReport<"layout">
    >();

    const waiting = createStorage({ schema, adapter: asyncOnlyAdapter });

    expectTypeOf(waiting).not.toHaveProperty("migrateSync");
  });
});

describe("storedVersion", () => {
  it("takes a versioned key and answers a version or nothing", () => {
    expectTypeOf(storage.storedVersion("layout")).toEqualTypeOf<Promise<number | undefined>>();
    expectTypeOf(storage.storedVersionSync("finished")).toEqualTypeOf<number | undefined>();
  });

  it("refuses a key with no versions", () => {
    // @ts-expect-error - "theme" stores no version
    void storage.storedVersion("theme");
    // @ts-expect-error - a defineKey key stores no version either
    void storage.storedVersionSync("accent");
  });
});

describe("migrateValue", () => {
  it("answers with the latest version's value", () => {
    expectTypeOf(migrateValue(schema, "layout", { v: 1, d: {} })).toEqualTypeOf<
      Promise<{ density: "compact" | "comfortable" }>
    >();
  });

  it("refuses a key with no versions", () => {
    // @ts-expect-error - "theme" has no steps to run
    void migrateValue(schema, "theme", "dark");
  });
});
