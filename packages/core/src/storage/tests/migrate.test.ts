import * as z from "zod";
import { describe, expect, it } from "vitest";

import { STORAGE_ERROR_CODE } from "../../errors/codes";
import { defineStorageSchema } from "../../schema/define-storage-schema";
import { defineVersions } from "../../schema/define-versions";
import { asyncStringSchema } from "../../../tests/fixtures/schemas";
import { MIGRATE_STATUS, migrateValue, unversionedKey } from "../migrate";

const v1 = z.object({ id: z.string() });
const v2 = z.object({ id: z.string(), email: z.string() });
const v3 = z.object({ id: z.string(), email: z.string(), name: z.string() });

const user = defineVersions(v1)
  .next(v2, (previous) => ({ ...previous, email: "e@x" }))
  .next(v3, (previous) => ({ ...previous, name: "N" }))
  .options({ key: "app:user" });

const schema = defineStorageSchema({
  user,
  theme: { schema: z.enum(["light", "dark"]) },
  note: defineVersions(z.string()).next(asyncStringSchema, (previous) => previous),
});

const latest = { id: "1", email: "e@x", name: "N" };

describe("MIGRATE_STATUS", () => {
  it("names every status a key's line in the report can carry", () => {
    expect(MIGRATE_STATUS).toEqual({
      Current: "current",
      Missing: "missing",
      Migrated: "migrated",
      Moved: "moved",
      Recovered: "recovered",
      Failed: "failed",
    });
  });
});

describe("migrateValue", () => {
  it("brings an envelope from the first version to the latest", async () => {
    expect(await migrateValue(schema, "user", { v: 1, d: { id: "1" } })).toEqual(latest);
  });

  it("starts from the version the envelope names", async () => {
    expect(await migrateValue(schema, "user", { v: 2, d: { id: "1", email: "e@x" } })).toEqual(
      latest,
    );
  });

  it("counts a bare value as version 1", async () => {
    expect(await migrateValue(schema, "user", { id: "1" })).toEqual(latest);
  });

  it("answers a value already at the latest version as it is", async () => {
    expect(await migrateValue(schema, "user", { v: 3, d: latest })).toEqual(latest);
  });

  it("leaves the fixture it was given untouched", async () => {
    const fixture = { v: 1, d: { id: "1" } };

    await migrateValue(schema, "user", fixture);

    expect(fixture).toEqual({ v: 1, d: { id: "1" } });
  });

  it("waits for a validator that answers later", async () => {
    expect(await migrateValue(schema, "note", { v: 1, d: "a" })).toBe("a");
  });

  it("rejects a value that does not match the version it claims, naming the stored name", async () => {
    await expect(migrateValue(schema, "user", { v: 2, d: { id: "1" } })).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.Validation,
      key: "user",
      physicalKey: "app:user",
    });
  });

  it("rejects a step that fails, naming the step", async () => {
    const broken = defineStorageSchema({
      user: defineVersions(v1).next(v2, () => {
        throw new Error("boom");
      }),
    });

    await expect(migrateValue(broken, "user", { id: "1" })).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.Migration,
      fromVersion: 1,
      toVersion: 2,
    });
  });

  it("rejects a step whose result the version it produces refuses", async () => {
    const careless = defineStorageSchema({
      user: defineVersions(v1).next(v2, (previous) => previous as never),
    });

    await expect(migrateValue(careless, "user", { id: "1" })).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.Migration,
      fromVersion: 1,
      toVersion: 2,
    });
  });

  it("rejects a version newer than the latest declared", async () => {
    await expect(migrateValue(schema, "user", { v: 4, d: latest })).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.UnknownVersion,
      storedVersion: 4,
      latestVersion: 3,
    });
  });

  it("runs the steps alone, with no recover, policy or default to stand in", async () => {
    const forgiving = defineStorageSchema({
      user: defineVersions(v1)
        .next(v2, (previous) => ({ ...previous, email: "e@x" }))
        .options({
          default: { id: "0", email: "d@x" },
          onInvalid: "fallback",
          recover: () => ({ id: "0", email: "r@x" }),
        }),
    });

    await expect(migrateValue(forgiving, "user", { v: 1, d: {} })).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.Validation,
    });
  });

  it("refuses a key that does not declare versions", async () => {
    await expect(migrateValue(schema, "theme" as never, "dark")).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.InvalidSchema,
      message: expect.stringContaining("`migrateValue` works with a key's versions"),
    });
  });

  it("refuses a key the schema does not declare", async () => {
    await expect(migrateValue(schema, "nope" as never, 1)).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.UnknownKey,
    });
  });

  it("does not find a key on the prototype chain", async () => {
    await expect(migrateValue(schema, "toString" as never, 1)).rejects.toMatchObject({
      code: STORAGE_ERROR_CODE.UnknownKey,
    });
  });
});

describe("unversionedKey", () => {
  it("names the key and what was asked of it", () => {
    expect(unversionedKey("theme", "storedVersion").message).toBe(
      '`storedVersion` works with a key\'s versions, and "theme" does not declare any. Declare it with `defineVersions`.',
    );
  });

  it("is a schema error, since asking is a programming mistake", () => {
    expect(unversionedKey("theme", "storedVersion").code).toBe(STORAGE_ERROR_CODE.InvalidSchema);
  });
});
