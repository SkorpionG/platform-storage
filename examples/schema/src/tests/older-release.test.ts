import {
  createStorage,
  memoryAdapter,
  StorageAdapterError,
  StorageMigrationError,
  StorageSerializationError,
} from "@platform-storage/core";
import { describe, expect, it } from "vitest";

import {
  describeMigration,
  OLDER_RELEASE,
  OLDER_RELEASE_PREFIX,
  plantOlderRelease,
  versionFailureLabel,
  versionLabel,
} from "../older-release";
import { appSchema } from "../schema";

/** A migration storage over memory, with what an older release left planted the way each app plants it. */
async function arrange() {
  const adapter = memoryAdapter();
  const older = createStorage({ schema: appSchema, adapter, prefix: OLDER_RELEASE_PREFIX });

  await plantOlderRelease(older, (name, value) => {
    adapter.setSync(name, JSON.stringify(value));
  });

  return { adapter, older };
}

describe("plantOlderRelease", () => {
  it("leaves every value under the prefix, under the name an older release used", async () => {
    const { adapter } = await arrange();

    expect([...adapter.entries.keys()]).toEqual(
      OLDER_RELEASE.map(({ name }) => `${OLDER_RELEASE_PREFIX}${name}`),
    );
  });
});

describe("planting again after a migration", () => {
  it("starts from what an older release left, so every case shows again", async () => {
    const { adapter, older } = await arrange();

    await older.migrate();
    await plantOlderRelease(older, (name, value) => {
      adapter.setSync(name, JSON.stringify(value));
    });

    expect((await older.migrate()).user).toEqual({
      status: "moved",
      from: `${OLDER_RELEASE_PREFIX}legacy:user`,
    });
    expect(adapter.entries.has(`${OLDER_RELEASE_PREFIX}legacy:user`)).toBe(false);
  });
});

describe("OLDER_RELEASE", () => {
  it("has a value for each thing migrate can do with what it finds, as each one says", async () => {
    const { older } = await arrange();

    expect(await older.migrate({ keys: OLDER_RELEASE.map(({ key }) => key) })).toMatchObject({
      layout: { status: "migrated", from: 1, to: 2 },
      user: { status: "moved", from: `${OLDER_RELEASE_PREFIX}legacy:user` },
      accent: { status: "recovered" },
      theme: { status: "failed" },
    });
  });

  it("names the version the layout starts at, and the one it ends at", async () => {
    const { older } = await arrange();

    expect(await older.storedVersion("layout")).toBe(1);
    await older.migrate();
    expect(await older.storedVersion("layout")).toBe(2);
  });
});

describe("describeMigration", () => {
  it("turns each line into a tone and a few words in schema order, leaving out keys that held nothing", async () => {
    const { older } = await arrange();

    expect(describeMigration(await older.migrate())).toEqual([
      { key: "theme", status: "failed", tone: "danger", detail: "VALIDATION, left as it was" },
      { key: "user", status: "moved", tone: "success", detail: "from older:legacy:user" },
      { key: "layout", status: "migrated", tone: "success", detail: "version 1 → 2" },
      { key: "accent", status: "recovered", tone: "info", detail: "repaired and saved" },
    ]);
  });

  it("says nothing moves a second time", async () => {
    const { older } = await arrange();

    await older.migrate();

    expect(describeMigration(await older.migrate()).map(({ status }) => status)).toEqual([
      "failed",
      "current",
      "current",
      "current",
    ]);
  });

  it("names where a value was found when it was brought forward or repaired under an old name", () => {
    expect(
      describeMigration({
        layout: { status: "migrated", from: 1, to: 2, movedFrom: "old:layout" },
        accent: { status: "recovered", movedFrom: "old:accent" },
        theme: {
          status: "failed",
          error: new StorageMigrationError({
            key: "theme",
            physicalKey: "theme",
            fromVersion: 1,
            toVersion: 2,
            raw: undefined,
          }),
        },
      }).map(({ detail }) => detail),
    ).toEqual(["version 1 → 2, from old:layout", "from old:accent", "MIGRATION, left as it was"]);
  });
});

describe("describeMigration of a move whose old names were not all removed", () => {
  it("warns, and names what is left", () => {
    const refusal = new StorageAdapterError({
      adapter: "memory",
      operation: "remove",
      physicalKey: "older:legacy:user",
    });

    expect(
      describeMigration({
        user: { status: "moved", from: "older:legacy:user", cleanupError: refusal },
      }),
    ).toEqual([
      {
        key: "user",
        status: "moved",
        tone: "warning",
        detail: "from older:legacy:user, older:legacy:user left (ADAPTER)",
      },
    ]);
  });
});

describe("versionLabel", () => {
  it("shows a version as its number, and nothing stored as words", () => {
    expect(versionLabel(2)).toBe("2");
    expect(versionLabel(undefined)).toBe("nothing stored");
  });
});

describe("versionFailureLabel", () => {
  it("shows the library's code, short enough for a badge", () => {
    const error = new StorageSerializationError({
      key: "layout",
      physicalKey: "older:layout",
      direction: "deserialize",
      raw: "{not json",
    });

    expect(versionFailureLabel(error)).toBe("SERIALIZATION");
  });

  it("shows one word for anything that is not the library's", () => {
    expect(versionFailureLabel(new Error("boom"))).toBe("unreadable");
  });
});
