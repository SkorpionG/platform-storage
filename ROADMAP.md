# Roadmap

What is deliberately out of scope, and the direction each item would take.

Nothing here is a commitment or a date. The list exists so that cut scope is recorded rather than remembered.

## Why values are stored bare

What a backend holds is exactly what the schema produced, with nothing wrapped around it. A key therefore stays readable by code that never loaded this library, and nothing is spent storing a wrapper.

A key that declares versions is the one exception, because it has to record its version somewhere. It stores `{ v, d }`, and a value with no envelope reads as its first version, which is what lets an existing key adopt versions with no migration of its own.

## Toward 1.0

Both entries in this section change public signatures, so they are candidates for a 1.0.0 rather than another minor release. Anything else breaking is worth batching with them, such as refusing `readUnprefixed` without a prefix at compile time, under Tooling below.

### A list of adapters

`createStorage` and every platform factory take one `fallback`. A list would try each adapter in turn, for a third choice such as `localStorage`, then `sessionStorage`, then memory, or an extension's `sync` area, then `local`, then memory.

Where it touches the code:

- `withFallback` in `packages/core/src/adapter/with-fallback.ts` pairs exactly two halves. `offered` and `eitherOf` there decide which optional methods the pair exposes, and `chosen()` answers `"primary"` or `"fallback"`.
- `createStorage` pairs the `fallback` once, before anything reads either half, and `CreateStorageResult` in `packages/core/src/storage/platform-storage.ts` works out the synchronous half from both adapters. The web factories narrow their `fallback` to adapters that answer immediately.
- The published `FallbackOption`, `FallbackChoice` and `hasFallback`, and the Next example's server panel, which shows `chosen()`.

Decisions still open:

- Whether the list is a new option beside `fallback`, or `fallback` itself accepting a list. Changing what `fallback` or `chosen()` accepts or answers is what would make this breaking.
- What `chosen()` answers for more than two adapters: a position, the adapter's name, or the adapter itself, and whether two adapters keep `"primary"` and `"fallback"`.
- Whether the list folds through nested `withFallback` pairs, which keeps one implementation but nests the answer to `chosen()`, or a flat chooser probes each adapter once in order.
- How the wire types are checked across a list. Today an adapter that could answer with something the primary never would is refused as its fallback; across a list that needs a variadic tuple type whose errors stay readable.
- The synchronous half, present only when every adapter answers immediately, as a check over the whole tuple.
- Whether an optional method such as `keys`, a batch call, `clear` or `subscribe` is offered only when every adapter has it, as the pair does now, and what the types say when only the chosen one matters at run time.
- Whether `"memory"` may appear anywhere in the list or only last.
- Whether the choice is ever made again, such as when `localStorage` becomes reachable after the first use, or stays fixed as it does now.

### Parameterized keys

A key whose stored name is computed from arguments, such as a user id and a workspace id, so one declaration covers a value kept per entity. Today an application either builds the name by hand and loses the schema's typing, or declares a key per entity.

Where it touches the code:

- The key definition in `packages/core/src/schema/key-definition.ts`, whose `key` is a fixed string, and which would need a second type parameter for the arguments.
- `resolveStoredNames` and `checkStoredNames` in `packages/core/src/schema/stored-names.ts`, which resolve every name once and prove no two keys collide. With templates a collision becomes an overlap between patterns, such as `user:{id}` against `user:settings`.
- Every operation in `packages/core/src/storage/platform-storage.ts`, the synchronous half included, which would take the arguments for a templated key and nothing for a fixed one. `getMany`, `setMany` and the `migrate` report are keyed by logical key, so they cannot hold two instances of one template as they stand.
- `clear` and `migrate`, which walk the names the schema lists. Instances have to be discovered through the adapter's optional `keys`, and matched back to their template under the storage's prefix.
- `packages/core/src/storage/watchers.ts`, whose `owners` map takes a stored name to a logical key. A change to `user:42` has to be matched to its template and its arguments, and `watch` and `onChange` have to say which instance changed.
- `readFrom` and `readUnprefixed`, whose old names become templates too. Versioned keys and `recover` work per instance much as they do per key.
- The React package: every hook takes the arguments, and the caches in `packages/react/src/store`, `per-storage.ts`, `snapshot.ts` and the signatures in `key-list.ts`, need an identity that includes them. Arguments written inline are new on every render, which is the same trap as a per-call policy through the hooks, under React below.
- The examples, whose inspectors list stored names against the schema.

Decisions still open:

- How a template is written: a function from arguments to a name, which is flexible but cannot be matched back from a stored name, or a pattern such as `"user:{id}"`, which can be parsed back and typed through template literal types. Matching changes back to an instance points to a pattern.
- How the arguments are typed and checked: inferred from the pattern as strings, or declared with a schema so a number or an id format is validated, and how a separator inside a value is escaped.
- How a call names an instance: the arguments beside the key in every operation, or a handle for one instance whose methods take no key at all.
- What `clear()` with no target does to templated keys, which can only be found by listing the backend, and what happens on an adapter without `keys`.
- What a batch over several instances looks like, and what `migrate` reports per instance.
- What `watch` and `onChange` hand a listener for an instance, which changes their payload for every listener.
- Whether overlapping patterns are refused when the schema is declared, and how.
- Whether a `default` belongs to the template or can vary per instance.

## Next

### Migrations across keys

Splitting one key into two, merging two into one, or moving a value between them. None is key-local, so it needs a pass over the whole storage rather than a lazy per-key one, and somewhere to record how far that pass has run. `migrate` is the natural place to run it, but today it sees one key at a time, as versioned keys do.

The pass would check every step and write only once all of it has succeeded, so a failure partway leaves nothing half-moved; a backend without transactions narrows that window rather than closing it. It runs before any key's own chain, since it decides which key a value lives under.

### Devtools

A view of what is stored, against which schema, and what failed to validate. An adapter's optional `keys` is what it would read from.

### Per-key serializers

A serializer on the key definition, overriding the adapter's. Two motivations: storing a bare enum string so other code can read the key without this library, and lifting the requirement that a schema accept its own output as input.

A schema such as `z.string().transform(Number)` cannot be used today: `set` is typed to the value the key holds, and validation then rejects that value as input. Separating the stored form from the validated form is what would make a one-way transform work.

### Richer serializers

`Date`, `Map`, `Set` and `BigInt` round trips, as an opt-in serializer rather than a change to the JSON default. A backend transporting JSON values refuses such a value today rather than storing something else in its place, which is the safe answer but not an answer to the need.

### Encryption hooks

A serializer boundary is the natural seam. Needs care around key management, which is why it is not a first concern.

### A cookie backend

An adapter over `document.cookie`, for a small value that has to be shared across subdomains or reach a server. A cookie holds far less than the other backends, expires, and needs its domain and lifetime configured, so it would not simply be another `Storage`.

### More backends

IndexedDB in the web package, and MMKV or Expo SecureStore beside AsyncStorage. IndexedDB holds structured values rather than text and answers through transactions, so it is an adapter of its own rather than another `Storage`. SecureStore limits a value's size and the characters a key may use, and promises secrecy the rest of the API does not, so it needs its own semantics rather than a thin wrapper.

## React

### Suspense for the asynchronous hooks

A variant of the asynchronous value hook built on `use()`, so a component can render behind a boundary instead of branching on a status. Additive: the status-returning hook stays. It needs a cache keyed on the promise rather than the value, and a decision about what a refetch does to a boundary that has already resolved.

### Optimistic writes

A write over a slow backend shows the previous value until it lands. Publishing the new one immediately is delicate: a write validates and may normalize, so the value shown optimistically can be one the storage would never hold, and a rejected write then has to roll back to something that may itself have been superseded.

### A per-call policy through the hooks

The synchronous read takes a per-call invalid-data policy and the hooks do not.

Adding an options parameter naively would be a trap: an object written at a call site is new on every render, and a function has no identity that can be compared at all, so neither can take part in the cache that keeps a snapshot stable. An answer has to give the policy a stable identity.

Until there is one, policy belongs where it already works — on the key, or on the storage, declared outside React.

### An error log through context

`createStorageErrorLog()` builds a log of its own, and `useStorageErrors(log)` is handed it. A provider would let the hook find the nearest log instead. It would be a second way to name the same log, and a storage's `onError` is chosen when the storage is built, outside React, so the provider could never point a storage at its log: both would still have to be wired by hand.

## Tooling

### Type-aware linting

oxlint gains type-aware rules through a companion tracking the TypeScript 7 line, and this repository pins TypeScript 6. Every package already has its own `tsconfig.json`, so enabling them later is a config change.

### TypeScript 7

`latest` on npm is now the Go-native port. Revisit once the declaration-emit and typecheck tooling here is validated against it.

### Checking an inline `onInvalid` callback

A callback written inline inside `defineStorageSchema` has its return trusted rather than checked. The object is inferred and then constrained against a type derived from itself, so the callback gets no usable expectation to meet.

`defineKey(schema, options)` is the checked form and covers the case today.

### Refusing `readUnprefixed` without a prefix at compile time

The rule is checked when a storage is built. A union type would catch it while typing, but `CreateStorageOptions` would then stop being an interface a consumer can extend, or `Omit` from and spread back into `createStorage`, which breaks code built on it. Worth revisiting alongside another breaking change.

### Isolated declarations

`isolatedDeclarations` would enforce explicit types on every export and unlock a faster declaration-emit path. Left off while the generic-heavy core types are still being written, since the two interact badly during design churn.

## Examples

### A scripted pass over the Expo app

Every screen of the Expo app has been checked by hand. Android can be driven from a terminal through `adb`, and the iOS simulator cannot without an accessibility grant, so a tool such as Maestro would be what scripts both.

### A SvelteKit or Nuxt app

A demonstration outside React, which is what would show the core is genuinely framework-agnostic rather than only designed to be.

### An Electron renderer

The web package claims Electron renderers, and nothing exercises one. A third React DOM app would also reopen the rule in `examples/AGENTS.md` against a shared package for platform-agnostic panels.

## Repository

### A contributing guide

`CONTRIBUTING.md`, once outside contributions are wanted. Until then the `AGENTS.md` files are the guide.
