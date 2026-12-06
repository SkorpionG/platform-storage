export { defineSyncAdapter, isSyncStorageAdapter } from "./adapter/adapter";
export type {
  AdapterChange,
  AdapterSubscription,
  StorageAdapter,
  SyncAdapterDefinition,
  SyncStorageAdapter,
  WireOf,
} from "./adapter/adapter";
export { memoryAdapter } from "./adapter/memory-adapter";
export type {
  MemoryAdapterOptions,
  MemoryAdapterWireOptions,
  MemoryStorageAdapter,
} from "./adapter/memory-adapter";
export { requireBackend } from "./adapter/require-backend";
export type { BackendContext, BackendSource } from "./adapter/require-backend";
export { hasFallback, withFallback } from "./adapter/with-fallback";
export type { FallbackChoice, FallbackOption } from "./adapter/with-fallback";

export { ERROR_BRAND, STORAGE_ERROR_CODE, STORAGE_OPERATION } from "./errors/codes";
export type { StorageErrorCode, StorageOperation, ValueOperation } from "./errors/codes";
export {
  PlatformStorageError,
  StorageAdapterError,
  StorageMigrationError,
  StorageQuotaExceededError,
  StorageSchemaError,
  StorageSerializationError,
  StorageUnavailableError,
  StorageUnsupportedError,
  StorageValidationError,
  UnknownStorageKeyError,
  UnknownStorageVersionError,
} from "./errors/errors";
export type {
  StorageAdapterErrorOptions,
  StorageMigrationErrorOptions,
  StorageSerializationErrorOptions,
  StorageUnsupportedErrorOptions,
  StorageValidationErrorOptions,
  UnknownStorageKeyErrorOptions,
  UnknownStorageVersionErrorOptions,
} from "./errors/errors";
export { formatIssues } from "./errors/format-issues";
export {
  isPlatformStorageError,
  isStorageQuotaError,
  isStorageValidationError,
} from "./errors/guards";

export { defineKey } from "./schema/define-key";
export { defineStorageSchema } from "./schema/define-storage-schema";
export type { ValidateDefinition } from "./schema/define-storage-schema";
export { defineVersions } from "./schema/define-versions";
export type { VersionChain, VersionedKey } from "./schema/define-versions";
export type {
  GetResult,
  KeyDefinition,
  KeyOf,
  KeyOptions,
  KeyVersion,
  SetValue,
  VersionedKeyOf,
} from "./schema/key-definition";
export { isStorageSchema, SCHEMA_BRAND } from "./schema/storage-schema";
export type {
  StorageSchema,
  StorageSchemaBrand,
  StorageSchemaDefinition,
} from "./schema/storage-schema";

export { jsonSerializer } from "./serializer/json-serializer";
export { passthroughSerializer } from "./serializer/passthrough-serializer";
export type { SerializationDirection, Serializer } from "./serializer/serializer";

export { CLEAR_TARGET } from "./storage/clear-targets";
export type { ClearTarget, ClearTargets } from "./storage/clear-targets";
export { createStorage } from "./storage/create-storage";
export { MIGRATE_STATUS, migrateValue } from "./storage/migrate";
export type { MigrateOutcome, MigrateStatus } from "./storage/migrate";
export type {
  CreateStorageOptions,
  CreateStorageResult,
  GetManyOptions,
  GetManyResult,
  GetOptions,
  MigrateOptions,
  MigrateReport,
  SetManyValues,
  PlatformStorage,
  StorageChange,
  SyncPlatformStorage,
  SyncStorageMethods,
} from "./storage/platform-storage";
export { DEFAULT_INVALID_POLICY, INVALID_POLICY } from "./storage/invalid-policy";
export type {
  InvalidContext,
  InvalidPolicy,
  OnInvalid,
  OnInvalidCallback,
} from "./storage/invalid-policy";

export type { JsonArray, JsonObject, JsonPrimitive, JsonValue } from "./types/json";
export type {
  SchemaInput,
  SchemaIssue,
  SchemaOutput,
  StandardSchemaV1,
} from "./types/standard-schema";
export type { Immutable, MaybePromise } from "./types/utils";
