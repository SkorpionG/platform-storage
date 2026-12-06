import { describe, expectTypeOf, it } from "vitest";

import { jsonSerializer, MIGRATE_STATUS, migrateValue } from "../index";
import type { AsyncStorageLike, Serializer } from "../index";

describe("@platform-storage/react-native entry point", () => {
  it("re-exports the core API, so an app installs one package", () => {
    expectTypeOf(jsonSerializer).toEqualTypeOf<Serializer<string>>();
    expectTypeOf(migrateValue).toBeFunction();
    expectTypeOf(MIGRATE_STATUS.Migrated).toEqualTypeOf<"migrated">();
  });

  it("reads a missing key as null, matching AsyncStorage rather than the core API", () => {
    // The adapter maps this to `undefined`; the seam is deliberately here.
    expectTypeOf<AsyncStorageLike["getItem"]>().returns.toEqualTypeOf<Promise<string | null>>();
  });
});
