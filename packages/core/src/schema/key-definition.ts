import type { OnInvalid } from "../storage/invalid-policy";
import type { SchemaInput, SchemaOutput, StandardSchemaV1 } from "../types/standard-schema";
import type { Immutable } from "../types/utils";

/** One shape a key has had. Every version after the first says how to reach it from the one before. */
export interface KeyVersion {
  readonly schema: StandardSchemaV1;
  /** Brings a value of the previous version forward. The parameter is `never` so that a step typed against any one version fits here; each is only ever handed that version's output. */
  readonly up?: ((previous: never) => unknown) | undefined;
}

/**
 * One entry in a storage schema: what a key holds, where it is stored, and what to do when either expectation is not met.
 */
export interface KeyDefinition<
  Schema extends StandardSchemaV1 = StandardSchemaV1,
  Result = SchemaOutput<Schema> | undefined,
> {
  /** Any Standard Schema validator: Zod, Valibot, ArkType, or your own. */
  readonly schema: Schema;

  /**
   * The name written to the backend, before any storage `prefix`. Defaults to the logical key.
   *
   * Keeping the two separate is what lets the stored name change without touching the name application code reads.
   */
  readonly key?: string | undefined;

  /**
   * Set to `false` to keep this key out of a storage's `prefix`, for a name something else owns.
   *
   * The key and its `readFrom` names are then stored exactly as written, whatever prefix the storage has.
   */
  readonly prefixed?: boolean | undefined;

  /**
   * Names this key used to be stored under, in the order they should be tried.
   *
   * When the current name holds nothing, a read tries these in turn, and a value found under one is validated, moved to the current name and returned. It costs nothing until the current name turns up empty, and the entry can be deleted once the old names no longer matter.
   */
  readonly readFrom?: ReadonlyArray<string> | undefined;

  /**
   * The value a read returns when nothing is stored.
   *
   * Declaring one removes `undefined` from the result type. The value is returned as given rather than copied, so it should not be mutated by callers; where each read should get a fresh object, put the default in the schema as a factory instead.
   */
  readonly default?: SchemaOutput<Schema> | undefined;

  /**
   * Overrides the storage-wide policy for this key alone.
   *
   * A policy name is always checked. A callback written inline inside `defineStorageSchema` has its return value trusted rather than checked, because there the definition and the rule it must satisfy are being worked out from each other and the callback gets no usable expectation to meet. Declare the key with `defineKey(schema, options)` to have the callback checked; passing one to a single `get` call is checked too, since nothing is being inferred there.
   */
  readonly onInvalid?: OnInvalid<Result> | undefined;

  /**
   * Repairs a stored value the schema rejects, and has the repair written back.
   *
   * Receives the stored value as `unknown`, or the stored text where it could not even be parsed. Answer `undefined` when it cannot be repaired, and the invalid-data policy decides as usual. Synchronous, so it can serve a synchronous read too.
   *
   * Written inline inside `defineStorageSchema`, its return value is trusted at compile time as `onInvalid`'s is, and still validated when it runs. Declare the key with `defineKey` or `.options` to have it checked.
   */
  readonly recover?: ((raw: unknown) => Result | undefined) | undefined;

  /** Every shape this key has had, oldest first, with `schema` as the last of them. Written by `defineVersions`. */
  readonly versions?: ReadonlyArray<KeyVersion> | undefined;
}

/**
 * Everything a key declares apart from its schema, checked against that schema.
 *
 * One shape serves both places a key can be declared: `defineKey`, which knows the schema and so can hold an `onInvalid` callback to the values it produces, and `defineStorageSchema`, which cannot and leaves `InvalidResult` as `unknown`.
 *
 * `default` is compared against a deeply readonly view of the output, because both declaration sites infer literals with a `const` type parameter and that makes every array and object in a default readonly.
 */
export interface KeyOptions<Schema extends StandardSchemaV1, InvalidResult = SchemaOutput<Schema>> {
  /** The name written to the backend, before any storage `prefix`. Defaults to the logical key. */
  readonly key?: string | undefined;
  /** Set to `false` to keep this key out of a storage's `prefix`, for a name something else owns. */
  readonly prefixed?: boolean | undefined;
  /** Names this key used to be stored under. A read that finds nothing at the current name moves a value found under one of these. */
  readonly readFrom?: ReadonlyArray<string> | undefined;
  /** The value a read returns when nothing is stored. Declaring one removes `undefined` from the result type. */
  readonly default?: Immutable<SchemaOutput<Schema>> | undefined;
  /** Overrides the storage-wide invalid-data policy for this key alone. */
  readonly onInvalid?: OnInvalid<InvalidResult> | undefined;
  /** Repairs a stored value the schema rejects, and has the repair written back. Answer `undefined` when it cannot be repaired. */
  readonly recover?: ((raw: unknown) => InvalidResult | undefined) | undefined;
}

/** The logical keys a schema declares. */
export type KeyOf<Definition> = Extract<keyof Definition, string>;

/** The logical keys a schema declares with `defineVersions`, which are the only ones that store a version. */
export type VersionedKeyOf<Definition> = {
  [Key in KeyOf<Definition>]: Definition[Key] extends {
    readonly versions: ReadonlyArray<KeyVersion>;
  }
    ? Key
    : never;
}[KeyOf<Definition>];

/**
 * What `get` returns for one key.
 *
 * `undefined` is dropped when a read can never produce it: either the definition declares a `default`, or the schema itself accepts `undefined` as input and so answers for a missing value. The second case is what makes `z.default()` and `z.optional()` work without restating anything here.
 *
 * A `z.catch()` schema is not one of those, because its input type is its value type. A catch governs data that is *invalid*, which it absorbs before any policy runs; it says nothing about data that is *absent*. Declare a `default` alongside it to cover both.
 */
export type GetResult<Definition> = Definition extends {
  readonly schema: infer Schema extends StandardSchemaV1;
}
  ? Definition extends { readonly default: infer Default }
    ? undefined extends Default
      ? SchemaOutput<Schema> | undefined
      : SchemaOutput<Schema>
    : undefined extends SchemaInput<Schema>
      ? SchemaOutput<Schema>
      : SchemaOutput<Schema> | undefined
  : never;

/**
 * What `set` accepts for one key.
 *
 * The schema's output type, not its input: storage holds the normalized value, and an input type would silently widen to `unknown` for a schema built with `z.catch()`, which would disable write-time checking exactly where it is most wanted.
 */
export type SetValue<Definition> = Definition extends {
  readonly schema: infer Schema extends StandardSchemaV1;
}
  ? SchemaOutput<Schema>
  : never;
