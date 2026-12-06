import * as z from "zod";
import { describe, expect, it, vi } from "vitest";

import {
  createStorage,
  defineKey,
  defineStorageSchema,
  defineVersions,
  memoryAdapter,
  MIGRATE_STATUS,
  STORAGE_ERROR_CODE,
  StorageQuotaExceededError,
  StorageSchemaError,
  StorageUnavailableError,
} from "../src/index";
import type { PlatformStorageError, StandardSchemaV1, StorageAdapter } from "../src/index";
import { asyncStringSchema, themeSchema, userSchema } from "./fixtures/schemas";
import {
  areaAdapter,
  batchingAdapter,
  failingAdapter,
  gate,
  recordingAdapter,
  unavailableAdapter,
} from "./fakes/adapters";

const layoutV1 = z.object({ compact: z.boolean() });
const layoutV2 = z.object({ density: z.enum(["compact", "comfortable"]) });

const layout = defineVersions(layoutV1).next(layoutV2, (previous) => ({
  density: previous.compact ? "compact" : "comfortable",
}));

const accentSchema = z.enum(["blue", "green"]);

const accent = defineKey(accentSchema, {
  recover: (raw) => {
    const repaired = accentSchema.safeParse(String(raw).toLowerCase());

    return repaired.success ? repaired.data : undefined;
  },
});

const schema = defineStorageSchema({
  layout,
  user: { schema: userSchema, key: "app:user", readFrom: ["legacy:user"] },
  accent,
  theme: { schema: themeSchema },
  nickname: { schema: z.string() },
});

const stored = (value: unknown): string => JSON.stringify(value);

function harness(initial: Readonly<Record<string, string>> = {}) {
  const errors: Array<PlatformStorageError> = [];
  const adapter = memoryAdapter({ initial });
  const storage = createStorage({
    schema,
    adapter,
    onError: (error) => {
      errors.push(error);
    },
  });
  const held = (name: string): unknown => {
    const wire = adapter.entries.get(name);

    return wire === undefined ? undefined : JSON.parse(wire);
  };

  return { storage, adapter, errors, held };
}

describe("migrate", () => {
  it("brings every key up to date and says what it did for each", async () => {
    const { storage, held } = harness({
      layout: stored({ v: 1, d: { compact: true } }),
      "legacy:user": stored({ id: "1", name: "Ada" }),
      accent: stored("GREEN"),
      theme: stored("dark"),
    });

    expect(await storage.migrate()).toEqual({
      layout: { status: "migrated", from: 1, to: 2 },
      user: { status: "moved", from: "legacy:user" },
      accent: { status: "recovered" },
      theme: { status: "current" },
      nickname: { status: "missing" },
    });
    expect(held("layout")).toEqual({ v: 2, d: { density: "compact" } });
    expect(held("app:user")).toEqual({ id: "1", name: "Ada" });
    expect(held("legacy:user")).toBeUndefined();
    expect(held("accent")).toBe("green");
    expect(held("theme")).toBe("dark");
  });

  it("names its statuses with MIGRATE_STATUS", async () => {
    const { storage } = harness({ layout: stored({ v: 1, d: { compact: false } }) });

    const report = await storage.migrate({ keys: ["layout", "nickname"] });

    expect(report.layout.status).toBe(MIGRATE_STATUS.Migrated);
    expect(report.nickname.status).toBe(MIGRATE_STATUS.Missing);
  });

  it("counts a value stored before the key had versions as version 1", async () => {
    const { storage, held } = harness({ layout: stored({ compact: false }) });

    expect(await storage.migrate({ keys: ["layout"] })).toEqual({
      layout: { status: "migrated", from: 1, to: 2 },
    });
    expect(held("layout")).toEqual({ v: 2, d: { density: "comfortable" } });
  });

  it("brings a value found under an old name forward and moves it in the same save", async () => {
    const adapter = memoryAdapter({ initial: { "old:layout": stored({ compact: true }) } });
    const storage = createStorage({
      schema: defineStorageSchema({ layout: layout.options({ readFrom: ["old:layout"] }) }),
      adapter,
    });

    expect(await storage.migrate()).toEqual({
      layout: { status: "migrated", from: 1, to: 2, movedFrom: "old:layout" },
    });
    expect(JSON.parse(adapter.entries.get("layout") as string)).toEqual({
      v: 2,
      d: { density: "compact" },
    });
    expect(adapter.entries.has("old:layout")).toBe(false);
  });

  it("says where a value it recovered was found", async () => {
    const adapter = memoryAdapter({ initial: { "old:accent": stored("BLUE") } });
    const storage = createStorage({
      schema: defineStorageSchema({
        accent: defineKey(accentSchema, {
          readFrom: ["old:accent"],
          recover: (raw) => (raw === "BLUE" ? "blue" : undefined),
        }),
      }),
      adapter,
    });

    expect(await storage.migrate()).toEqual({
      accent: { status: "recovered", movedFrom: "old:accent" },
    });
    expect(adapter.entries.get("accent")).toBe('"blue"');
  });

  it("moves a value left from before a prefix in under it", async () => {
    const adapter = memoryAdapter({ initial: { theme: stored("dark") } });
    const storage = createStorage({
      schema: defineStorageSchema({ theme: { schema: themeSchema } }),
      adapter,
      prefix: "app:",
      readUnprefixed: true,
    });

    expect(await storage.migrate()).toEqual({ theme: { status: "moved", from: "theme" } });
    expect(adapter.entries.get("app:theme")).toBe('"dark"');
    expect(adapter.entries.has("theme")).toBe(false);
  });

  it("brings a versioned value left from before a prefix forward, saying where it was", async () => {
    const adapter = memoryAdapter({ initial: { layout: stored({ compact: false }) } });
    const storage = createStorage({
      schema: defineStorageSchema({ layout }),
      adapter,
      prefix: "app:",
      readUnprefixed: true,
    });

    expect(await storage.migrate()).toEqual({
      layout: { status: "migrated", from: 1, to: 2, movedFrom: "layout" },
    });
    expect(adapter.entries.get("app:layout")).toBe(stored({ v: 2, d: { density: "comfortable" } }));
    expect(adapter.entries.has("layout")).toBe(false);
  });

  describe("data it cannot carry", () => {
    it("is left as it was and reported with the reason", async () => {
      const bad = stored({ v: 1, d: { compact: "yes" } });
      const { storage, adapter, errors } = harness({ layout: bad });

      const report = await storage.migrate({ keys: ["layout"] });

      expect(report.layout).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Validation, key: "layout" },
      });
      expect(adapter.entries.get("layout")).toBe(bad);
      expect(errors.map((error) => error.code)).toEqual([STORAGE_ERROR_CODE.Validation]);
    });

    it("includes data from a newer release, which is never touched", async () => {
      const newer = stored({ v: 3, d: { density: "compact", extra: true } });
      const { storage, adapter } = harness({ layout: newer });

      expect((await storage.migrate({ keys: ["layout"] })).layout).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.UnknownVersion, storedVersion: 3, latestVersion: 2 },
      });
      expect(adapter.entries.get("layout")).toBe(newer);
    });

    it("includes a step that throws, naming the step", async () => {
      const broken = defineVersions(z.string()).next(z.string(), () => {
        throw new Error("boom");
      });
      const adapter = memoryAdapter({ initial: { note: stored({ v: 1, d: "a" }) } });
      const storage = createStorage({ schema: defineStorageSchema({ note: broken }), adapter });

      expect((await storage.migrate()).note).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Migration, fromVersion: 1, toVersion: 2 },
      });
      expect(adapter.entries.get("note")).toBe(stored({ v: 1, d: "a" }));
    });

    it("includes a step that returns a promise, which a step may not", async () => {
      const promising = defineVersions(z.string()).next(
        z.string(),
        (previous) => Promise.resolve(previous) as never,
      );
      const adapter = memoryAdapter({ initial: { note: stored({ v: 1, d: "a" }) } });
      const storage = createStorage({ schema: defineStorageSchema({ note: promising }), adapter });

      expect((await storage.migrate()).note).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Migration, fromVersion: 1 },
      });
      expect(adapter.entries.get("note")).toBe(stored({ v: 1, d: "a" }));
    });

    it("is never removed or thrown, whatever the key or the storage asks for", async () => {
      const bad = stored({ v: 1, d: { compact: "yes" } });
      const adapter = memoryAdapter({ initial: { layout: bad, theme: stored("mauve") } });
      const storage = createStorage({
        schema: defineStorageSchema({
          layout: layout.options({ onInvalid: "throw" }),
          theme: { schema: themeSchema },
        }),
        adapter,
        onInvalid: "remove",
      });

      const report = await storage.migrate();

      expect(report.layout.status).toBe("failed");
      expect(report.theme.status).toBe("failed");
      expect(adapter.entries.get("layout")).toBe(bad);
      expect(adapter.entries.get("theme")).toBe(stored("mauve"));
    });
  });

  describe("the keys it is given", () => {
    it("brings only those up to date, and answers only for them", async () => {
      const { storage, held } = harness({
        layout: stored({ compact: true }),
        "legacy:user": stored({ id: "1", name: "Ada" }),
      });

      expect(await storage.migrate({ keys: ["layout"] })).toEqual({
        layout: { status: "migrated", from: 1, to: 2 },
      });
      expect(held("legacy:user")).toEqual({ id: "1", name: "Ada" });
    });

    it("takes a key listed twice once", async () => {
      const { storage } = harness({ theme: stored("dark") });

      expect(await storage.migrate({ keys: ["theme", "theme"] })).toEqual({
        theme: { status: "current" },
      });
    });

    it("answers an empty list with an empty report", async () => {
      const { storage } = harness();

      expect(await storage.migrate({ keys: [] })).toEqual({});
    });

    it("rejects an undeclared key before reading anything", async () => {
      const adapter = recordingAdapter();
      const storage = createStorage({ schema, adapter });

      await expect(storage.migrate({ keys: ["nope"] as never })).rejects.toMatchObject({
        code: STORAGE_ERROR_CODE.UnknownKey,
      });
      expect(adapter.calls).toEqual([]);
    });
  });

  describe("reaching the backend", () => {
    it("reads every name in one call where the backend has a batch call", async () => {
      const adapter = batchingAdapter({ layout: stored({ compact: true }) });
      const storage = createStorage({ schema, adapter });

      await storage.migrate();

      expect(adapter.calls.filter((call) => call.startsWith("get"))).toEqual([
        "getMany layout,app:user,legacy:user,accent,theme,nickname",
        "get layout",
      ]);
    });

    it("rejects when the backend cannot be read at all", async () => {
      const storage = createStorage({ schema, adapter: failingAdapter("offline") });

      await expect(storage.migrate()).rejects.toMatchObject({ code: STORAGE_ERROR_CODE.Adapter });
    });

    it("reports a save the backend refuses, and still finishes every other key", async () => {
      const errors: Array<PlatformStorageError> = [];
      const recording = recordingAdapter({
        layout: stored({ compact: true }),
        "legacy:user": stored({ id: "1", name: "Ada" }),
      });
      const adapter: StorageAdapter<string> = {
        ...recording,
        set: (key, value) =>
          key === "layout" ? Promise.reject(new Error("full")) : recording.set(key, value),
      };
      const storage = createStorage({
        schema,
        adapter,
        onError: (error) => {
          errors.push(error);
        },
      });

      const report = await storage.migrate();

      expect(report.layout).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Adapter, operation: "set", physicalKey: "layout" },
      });
      expect(report.user).toEqual({ status: "moved", from: "legacy:user" });
      expect(errors.map((error) => error.code)).toEqual([STORAGE_ERROR_CODE.Adapter]);
    });

    it("says when a moved value's old name could not be removed, which leaves it under both", async () => {
      const errors: Array<PlatformStorageError> = [];
      const recording = recordingAdapter({ "legacy:user": stored({ id: "1", name: "Ada" }) });
      const adapter: StorageAdapter<string> = {
        ...recording,
        remove: (key) =>
          key === "legacy:user" ? Promise.reject(new Error("locked")) : recording.remove(key),
      };
      const storage = createStorage({
        schema,
        adapter,
        onError: (error) => {
          errors.push(error);
        },
      });

      expect((await storage.migrate({ keys: ["user"] })).user).toMatchObject({
        status: "moved",
        from: "legacy:user",
        cleanupError: {
          code: STORAGE_ERROR_CODE.Adapter,
          operation: "remove",
          physicalKey: "legacy:user",
        },
      });
      expect(recording.entries.get("app:user")).toBe(stored({ id: "1", name: "Ada" }));
      expect(recording.entries.get("legacy:user")).toBe(stored({ id: "1", name: "Ada" }));
      expect(errors.map((error) => error.code)).toEqual([STORAGE_ERROR_CODE.Adapter]);
    });

    it("names the removal it could not make, which can be an old name other than the source", async () => {
      const base = memoryAdapter({
        initial: { "legacy-a": stored("Ada"), "legacy-b": stored("Grace") },
      });
      const adapter = {
        ...base,
        removeSync: (key: string): void => {
          if (key === "legacy-b") throw new Error("locked");
          base.removeSync(key);
        },
      };
      const storage = createStorage({
        schema: defineStorageSchema({
          user: { schema: z.string(), readFrom: ["legacy-a", "legacy-b"] },
        }),
        adapter,
      });

      expect(storage.migrateSync().user).toMatchObject({
        status: "moved",
        from: "legacy-a",
        cleanupError: { physicalKey: "legacy-b" },
      });
      expect(base.entries.get("user")).toBe(stored("Ada"));
      expect(base.entries.has("legacy-a")).toBe(false);
      expect(base.entries.get("legacy-b")).toBe(stored("Grace"));
    });

    it("names the adapter, the removal and the old name even where the adapter's own error does not", () => {
      const refusals = [
        new StorageSchemaError("custom adapter refused removal"),
        new StorageUnavailableError({ adapter: "custom", operation: "remove" }),
        new StorageUnavailableError({ adapter: "custom", operation: "get", physicalKey: "legacy" }),
      ];

      for (const refusal of refusals) {
        const base = memoryAdapter({ name: "custom", initial: { legacy: stored("hello") } });
        const adapter = {
          ...base,
          removeSync: (key: string): void => {
            if (key === "legacy") throw refusal;
            base.removeSync(key);
          },
        };
        const storage = createStorage({
          schema: defineStorageSchema({ note: { schema: z.string(), readFrom: ["legacy"] } }),
          adapter,
        });

        expect(storage.migrateSync().note).toMatchObject({
          status: "moved",
          from: "legacy",
          cleanupError: {
            code: STORAGE_ERROR_CODE.Adapter,
            adapter: "custom",
            operation: "remove",
            physicalKey: "legacy",
            cause: refusal,
          },
        });
        expect(base.entries.get("note")).toBe(stored("hello"));
        expect(base.entries.get("legacy")).toBe(stored("hello"));
      }
    });

    it("stops tidying at the first old name it cannot remove, and names that one", async () => {
      const recording = recordingAdapter({ "legacy-a": stored("Ada") });
      const adapter: StorageAdapter<string> = {
        ...recording,
        remove: (key) =>
          key === "legacy-a" ? Promise.reject(new Error("locked")) : recording.remove(key),
      };
      const storage = createStorage({
        schema: defineStorageSchema({
          user: { schema: z.string(), readFrom: ["legacy-a", "legacy-b"] },
        }),
        adapter,
      });

      expect((await storage.migrate()).user).toMatchObject({
        status: "moved",
        cleanupError: { physicalKey: "legacy-a" },
      });
      expect(recording.calls).not.toContain("remove legacy-b");
    });

    it("keeps an adapter's own error where it already names the old name", () => {
      const refusal = new StorageQuotaExceededError({
        adapter: "custom",
        operation: "remove",
        physicalKey: "legacy",
      });
      const base = memoryAdapter({ name: "custom", initial: { legacy: stored("hello") } });
      const adapter = {
        ...base,
        removeSync: (key: string): void => {
          if (key === "legacy") throw refusal;
          base.removeSync(key);
        },
      };
      const storage = createStorage({
        schema: defineStorageSchema({ note: { schema: z.string(), readFrom: ["legacy"] } }),
        adapter,
      });

      expect(storage.migrateSync().note).toMatchObject({ cleanupError: refusal });
    });

    it("says the same of a value brought forward or repaired from an old name", async () => {
      const recording = recordingAdapter({
        "old:layout": stored({ compact: true }),
        "old:accent": stored("BLUE"),
      });
      const adapter: StorageAdapter<string> = {
        ...recording,
        remove: (key) =>
          key.startsWith("old:") ? Promise.reject(new Error("locked")) : recording.remove(key),
      };
      const storage = createStorage({
        schema: defineStorageSchema({
          layout: layout.options({ readFrom: ["old:layout"] }),
          accent: defineKey(accentSchema, {
            readFrom: ["old:accent"],
            recover: (raw) => (raw === "BLUE" ? "blue" : undefined),
          }),
        }),
        adapter,
      });

      expect(await storage.migrate()).toMatchObject({
        layout: {
          status: "migrated",
          movedFrom: "old:layout",
          cleanupError: { physicalKey: "old:layout" },
        },
        accent: {
          status: "recovered",
          movedFrom: "old:accent",
          cleanupError: { physicalKey: "old:accent" },
        },
      });
      expect(recording.entries.get("layout")).toBe(stored({ v: 2, d: { density: "compact" } }));
      expect(recording.entries.get("old:layout")).toBe(stored({ compact: true }));
    });

    it("reports a move the backend refuses, leaving the value under its old name", async () => {
      const recording = recordingAdapter({ "legacy:user": stored({ id: "1", name: "Ada" }) });
      const adapter: StorageAdapter<string> = {
        ...recording,
        set: () => Promise.reject(new Error("full")),
      };
      const storage = createStorage({ schema, adapter });

      expect((await storage.migrate({ keys: ["user"] })).user).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Adapter, operation: "set", physicalKey: "app:user" },
      });
      expect(recording.entries.get("legacy:user")).toBe(stored({ id: "1", name: "Ada" }));
    });

    it("reports a repair the backend refuses to save, found under an old name", async () => {
      const recording = recordingAdapter({ "old:accent": stored("BLUE") });
      const adapter: StorageAdapter<string> = {
        ...recording,
        set: () => Promise.reject(new Error("full")),
      };
      const storage = createStorage({
        schema: defineStorageSchema({
          accent: defineKey(accentSchema, {
            readFrom: ["old:accent"],
            recover: (raw) => (raw === "BLUE" ? "blue" : undefined),
          }),
        }),
        adapter,
      });

      expect((await storage.migrate()).accent).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Adapter, operation: "set" },
      });
      expect(recording.entries.get("old:accent")).toBe(stored("BLUE"));
    });

    it("tries again a save an earlier read gave up on", async () => {
      let full = true;
      const recording = recordingAdapter({ layout: stored({ compact: true }) });
      const adapter: StorageAdapter<string> = {
        ...recording,
        set: (key, value) => (full ? Promise.reject(new Error("full")) : recording.set(key, value)),
      };
      const storage = createStorage({ schema, adapter });

      await storage.get("layout");
      full = false;
      await storage.get("layout");

      expect(recording.entries.get("layout")).toBe(stored({ compact: true }));

      expect((await storage.migrate({ keys: ["layout"] })).layout.status).toBe("migrated");
      expect(recording.entries.get("layout")).toBe(stored({ v: 2, d: { density: "compact" } }));
    });

    it("reports a save it declines because the result would not read back as the same value", async () => {
      const exclaiming = defineVersions(z.string()).next(
        z.string().transform((value) => `${value}!`),
        (previous) => previous,
      );
      const adapter = memoryAdapter({ initial: { shout: stored("hey") } });
      const storage = createStorage({
        schema: defineStorageSchema({ shout: exclaiming }),
        adapter,
      });

      expect((await storage.migrate()).shout).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Serialization },
      });
      expect(adapter.entries.get("shout")).toBe(stored("hey"));
    });

    it("lets a validator that throws reach the caller, as a bug rather than data", async () => {
      let calls = 0;
      const brittle: StandardSchemaV1<string, string> = {
        "~standard": {
          version: 1,
          vendor: "test",
          validate: (value) => {
            calls += 1;

            if (calls > 1) throw new Error("validator bug");

            return { value: value as string };
          },
        },
      };
      const adapter = memoryAdapter({ initial: { note: stored("a") } });
      const storage = createStorage({
        schema: defineStorageSchema({ note: defineVersions(z.string()).next(brittle, (p) => p) }),
        adapter,
      });

      await expect(storage.migrate()).rejects.toThrow("validator bug");
    });
  });

  describe("racing other work", () => {
    it("lets a write landing first win, and reports the key as current", async () => {
      const paused = gate();
      const adapter = batchingAdapter({ layout: stored({ compact: true }) }, (call) =>
        call.startsWith("getMany") ? paused.opened : undefined,
      );
      const storage = createStorage({ schema, adapter });

      const migrating = storage.migrate({ keys: ["layout"] });
      await vi.waitFor(() => {
        expect(adapter.calls).toContain("getMany layout");
      });
      await storage.set("layout", { density: "comfortable" });
      paused.open();

      expect(await migrating).toEqual({ layout: { status: "current" } });
      expect(adapter.entries.get("layout")).toBe(stored({ v: 2, d: { density: "comfortable" } }));
    });

    it("tries the save itself when a read gives up on it while the migration waits", async () => {
      const paused = gate();
      const batching = batchingAdapter({ layout: stored({ compact: true }) }, (call) =>
        call.startsWith("getMany") ? paused.opened : undefined,
      );
      const adapter: StorageAdapter<string> = {
        ...batching,
        set: () => Promise.reject(new Error("full")),
      };
      const storage = createStorage({ schema, adapter });

      const migrating = storage.migrate({ keys: ["layout"] });
      await vi.waitFor(() => {
        expect(batching.calls).toContain("getMany layout");
      });
      await storage.get("layout");
      paused.open();

      expect((await migrating).layout).toMatchObject({
        status: "failed",
        error: { code: STORAGE_ERROR_CODE.Adapter, operation: "set" },
      });
      expect(batching.entries.get("layout")).toBe(stored({ compact: true }));
    });

    it("saves once when two run together", async () => {
      const adapter = recordingAdapter({ layout: stored({ compact: true }) });
      const storage = createStorage({ schema, adapter });

      const reports = await Promise.all([
        storage.migrate({ keys: ["layout"] }),
        storage.migrate({ keys: ["layout"] }),
      ]);

      expect(new Set(reports.map((report) => report.layout.status))).toEqual(
        new Set(["current", "migrated"]),
      );
      expect(adapter.calls.filter((call) => call.startsWith("set"))).toEqual(["set layout"]);
    });
  });

  it("announces nothing of its own, because no key's value changes", async () => {
    const { storage } = harness({
      layout: stored({ compact: true }),
      "legacy:user": stored({ id: "1", name: "Ada" }),
    });
    const heard = vi.fn();
    storage.onChange(heard);
    storage.watch("layout", heard);

    await storage.migrate();

    expect(heard).not.toHaveBeenCalled();
  });

  it("is heard from a backend that reports its own writes only where a value moves name, as a read's move is", async () => {
    const adapter = areaAdapter({
      layout: { compact: true },
      "legacy:user": { id: "1", name: "Ada" },
    });
    const storage = createStorage({ schema, adapter });
    const heard = vi.fn();
    const watched = vi.fn();
    storage.onChange(heard);
    storage.watch("user", watched);

    expect(await storage.migrate()).toMatchObject({
      layout: { status: "migrated" },
      user: { status: "moved" },
    });
    await vi.waitFor(() => {
      expect(watched).toHaveBeenCalledOnce();
    });

    expect(heard.mock.calls).toEqual([["user"]]);
    expect(watched).toHaveBeenCalledWith(
      expect.objectContaining({ oldValue: undefined, newValue: { id: "1", name: "Ada" } }),
    );
  });

  describe("migrateSync", () => {
    it("answers without waiting", () => {
      const { storage, held } = harness({ layout: stored({ compact: true }) });

      expect(storage.migrateSync({ keys: ["layout", "theme"] })).toEqual({
        layout: { status: "migrated", from: 1, to: 2 },
        theme: { status: "missing" },
      });
      expect(held("layout")).toEqual({ v: 2, d: { density: "compact" } });
    });

    it("throws for a validator that answers later, as every synchronous method does", () => {
      const adapter = memoryAdapter({ initial: { note: stored({ v: 1, d: "a" }) } });
      const storage = createStorage({
        schema: defineStorageSchema({
          note: defineVersions(z.string()).next(asyncStringSchema, (previous) => previous),
        }),
        adapter,
      });

      expect(() => storage.migrateSync()).toThrow(
        expect.objectContaining({ code: STORAGE_ERROR_CODE.AsyncValidatorInSyncMode }),
      );
      expect(adapter.entries.get("note")).toBe(stored({ v: 1, d: "a" }));
    });

    it("works over a fallback chosen in place of a missing backend", () => {
      const storage = createStorage({ schema, adapter: unavailableAdapter(), fallback: "memory" });

      storage.setSync("theme", "dark");

      expect(storage.migrateSync()).toMatchObject({ theme: { status: "current" } });
    });
  });
});

describe("storedVersion", () => {
  it("answers the version a key is stored at", async () => {
    const { storage } = harness({ layout: stored({ v: 2, d: { density: "compact" } }) });

    expect(await storage.storedVersion("layout")).toBe(2);
  });

  it("counts a value stored before the key had versions as version 1", async () => {
    const { storage } = harness({ layout: stored({ compact: true }) });

    expect(await storage.storedVersion("layout")).toBe(1);
  });

  it("answers undefined when nothing is stored", async () => {
    const { storage } = harness();

    expect(await storage.storedVersion("layout")).toBeUndefined();
  });

  it("looks under the old names when the current one is empty", async () => {
    const adapter = memoryAdapter({ initial: { "old:layout": stored({ v: 1, d: {} }) } });
    const storage = createStorage({
      schema: defineStorageSchema({ layout: layout.options({ readFrom: ["old:layout"] }) }),
      adapter,
    });

    expect(await storage.storedVersion("layout")).toBe(1);
  });

  it("answers for a value that would fail validation, and a version newer than the code", async () => {
    const { storage, adapter } = harness({ layout: stored({ v: 1, d: { compact: "yes" } }) });

    expect(await storage.storedVersion("layout")).toBe(1);

    adapter.setSync("layout", stored({ v: 7, d: null }));

    expect(await storage.storedVersion("layout")).toBe(7);
  });

  it("never writes", async () => {
    const adapter = recordingAdapter({ layout: stored({ compact: true }) });
    const storage = createStorage({ schema, adapter });

    await storage.storedVersion("layout");

    expect(adapter.calls).toEqual(["get layout"]);
  });

  it("waits for a write already started on the key", async () => {
    const { storage } = harness({ layout: stored({ compact: true }) });

    void storage.set("layout", { density: "compact" });

    expect(await storage.storedVersion("layout")).toBe(2);
  });

  it("rejects stored text it cannot parse, and tells onError", async () => {
    const { storage, errors } = harness({ layout: "{not json" });

    await expect(storage.storedVersion("layout")).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.Serialization,
      direction: "deserialize",
    });
    expect(errors).toHaveLength(1);
  });

  it("refuses a key that does not declare versions", async () => {
    const { storage, errors } = harness();

    await expect(storage.storedVersion("theme" as never)).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.InvalidSchema,
      message: expect.stringContaining('"theme" does not declare any'),
    });
    expect(errors).toHaveLength(1);
  });

  it("answers without waiting through storedVersionSync", () => {
    const { storage } = harness({ layout: stored({ v: 2, d: { density: "compact" } }) });

    expect(storage.storedVersionSync("layout")).toBe(2);
  });
});
