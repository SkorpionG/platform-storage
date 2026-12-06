# platform-storage

[![CI](https://github.com/SkorpionG/platform-storage/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SkorpionG/platform-storage/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)

**Schema-first, type-safe storage for every JavaScript platform.**

Declare what your app stores, once. Every read and write is then validated at runtime and typed at compile time, whether the values live in `localStorage`, a browser extension's storage area, or React Native's AsyncStorage.

## Installation

One package per platform. Each re-exports the whole core API, so it is the only one you need.

| Platform                                 | Package                          |
| ---------------------------------------- | -------------------------------- |
| Browsers and Electron renderers          | `@platform-storage/web`          |
| Browser extensions, Chromium and Firefox | `@platform-storage/webextension` |
| React Native and Expo                    | `@platform-storage/react-native` |

```sh
# Install with npm
npm install @platform-storage/web zod

# Install with pnpm
pnpm add @platform-storage/web zod

# Install with Yarn
yarn add @platform-storage/web zod

# Install with Bun
bun add @platform-storage/web zod
```

Zod is one choice among many: any [Standard Schema](https://standardschema.dev) validator works, and none of them is a dependency of this project. Swap in Valibot or ArkType if you prefer.

Using React? Add the hooks beside whichever platform package you installed. They are not a platform package and do not replace one.

```sh
npm install @platform-storage/react
```

## Quick Start

```ts
import * as z from "zod";
import { createLocalStorage, defineStorageSchema } from "@platform-storage/web";

const schema = defineStorageSchema({
  theme: { schema: z.enum(["light", "dark"]), default: "light" },
  user: { schema: z.object({ id: z.string(), name: z.string() }), key: "app:user" },
});

const storage = createLocalStorage({ schema });

await storage.set("theme", "dark"); // ✅
await storage.set("theme", "blue"); // ❌ Type error

const theme = await storage.get("theme"); // "light" | "dark"
const user = await storage.get("user"); // { id: string; name: string } | undefined
```

`theme` has no `undefined` in its type because the key declares a default. `user` does, because nothing answers for it when the backend holds nothing.

## Features

### 1. Typed keys and values, from one declaration

The schema is the single source of truth. Keys autocomplete, values are checked against the validator you wrote, and nothing is restated at a call site.

```ts
await storage.get("theme"); // ✅ "light" | "dark"
await storage.get("them"); // ❌ Type error: not a declared key
await storage.set("user", { id: "u1" }); // ❌ Type error: `name` is missing
```

### 2. Validated on the way in and on the way out

Persisted data outlives the code that wrote it. A value may have been written by an older release, edited by hand in devtools, synced from another device, or written by different code on the same origin — so it is checked when it comes back, not only when it goes in.

```ts
localStorage.setItem("theme", '"solarized"'); // something else wrote this

await storage.get("theme"); // "light" — the declared default, not a crash
```

### 3. A read that survives bad data, without being silent

A value that no longer matches its schema falls back to the key's default rather than breaking the read. The `onError` observer still sees every failure, so nothing is swallowed. Choose `"throw"` when you would rather know loudly — per call, per key, or per storage.

```ts
const storage = createLocalStorage({
  schema,
  onError: (error) => console.warn(error.code, error.message),
});

await storage.get("theme", { onInvalid: "throw" }); // rejects instead of falling back
```

### 4. Synchronous reads where the platform allows one

Web storage answers immediately, so those storages also expose `getSync` and its siblings — which is what lets a first render paint a stored value with no loading state. On a platform that can only answer later, those methods are simply absent from the type.

```ts
const theme = storage.getSync("theme"); // "light" | "dark", no await

const area = createWebExtensionStorage({ schema });
area.getSync("theme"); // ❌ Type error: an area only ever answers later
```

On a server there is no `window`, so give the storage a fallback, and the same storage answers from memory there and from `localStorage` in a browser:

```ts
const storage = createLocalStorage({ schema, fallback: "memory" });
```

### 5. One schema, every platform

Switching platform means switching the import. The schema module itself has no DOM types and does not change.

```ts
import { createWebExtensionStorage } from "@platform-storage/webextension";
import { createReactNativeStorage } from "@platform-storage/react-native";

const synced = createWebExtensionStorage({ schema, area: "sync" });
const onDevice = createReactNativeStorage({ schema, asyncStorage: AsyncStorage });
```

### 6. `clear()` that only clears yours

An origin is shared. `clear()` removes the keys your schema declares and nothing else, so another library's data, another storage's data, and a token written by something else all survive.

```ts
localStorage.setItem("analytics:session", "abc");

await storage.clear();

localStorage.getItem("analytics:session"); // "abc" — untouched
```

Anything wider is asked for by name: `clear("undeclared")` removes leftovers the schema no longer lists, and `clear("everything")` empties the whole backend, in one call to the backend's own `clear` where it has one.

### 7. Errors you can branch on

Every failure carries a stable `code`. Branch on that rather than on the class, because an application that resolves two copies of a package holds two copies of each class and `instanceof` quietly stops matching across them.

```ts
import { isStorageQuotaError } from "@platform-storage/web";

try {
  await storage.set("recentSearches", next);
} catch (error) {
  if (!isStorageQuotaError(error)) throw error;
  await storage.set("recentSearches", next.slice(-10)); // evict and retry
}
```

### 8. Live across tabs and extension contexts

Hooks follow changes made in other tabs and contexts by themselves, and `watch` gives anything else the value before and after, read through the schema.

```ts
const stop = storage.watch("theme", ({ oldValue, newValue }) => {
  console.log(oldValue, "became", newValue);
});
```

### 9. Rename a stored key without losing what it holds

Changing where a value is stored would normally strand everything already written under the old name. Name the old one, and the first read moves the value across.

```ts
const schema = defineStorageSchema({
  recent: { schema: z.array(z.string()), key: "app:recent", readFrom: ["recentSearches"] },
});
```

### 10. Change a stored shape without writing a migration pass

Declare the shapes a key has had. Each step is typed against the version before it, and a value left by an older release is brought forward the first time it is read.

```ts
const layout = defineVersions(z.object({ compact: z.boolean() }))
  .next(z.object({ density: z.enum(["compact", "comfortable"]) }), (previous) => ({
    density: previous.compact ? "compact" : "comfortable",
  }))
  .options({ default: { density: "comfortable" } });

const schema = defineStorageSchema({ layout });
```

Data newer than the running code is never deleted or overwritten by a read. For a key other code also reads, `recover` repairs a rejected value and saves it while the key stays bare.

`await storage.migrate()` brings every key up to date at once and reports what it did for each, so a key nothing reads does not keep its old shape or its old name. `migrateValue` runs a key's steps over a fixture, for testing a migration without a storage.

### 11. Several storages on one backend

Give a storage a `prefix` and every name it stores under carries it, so two storages, or a storage and other code, can share one origin without colliding. `readUnprefixed` moves existing values in when a storage adopts a prefix.

```ts
const settings = createLocalStorage({ schema, prefix: "app:" }); // "theme" is stored as "app:theme"
```

### 12. Several keys in one call

`getMany`, `setMany` and `removeMany` reach the backend once for any number of keys, where it can take them together: an extension area, or AsyncStorage. Each key still reads and writes exactly as it would alone, and `setMany` validates every value before writing any.

```ts
const { theme, user } = await storage.getMany(["theme", "user"]);
await storage.setMany({ theme: "dark", user });
```

In React, `useStorageValues` and `useAsyncStorageValues` read several keys through one hook, in one backend call wherever the backend can take them together.

```tsx
const [{ theme, user }, writer] = useStorageValues(storage, ["theme", "user"]);
```

## Why

Key-value storage APIs have no idea what you intend to keep in them, so every project rebuilds the same scaffolding:

```ts
// Which keys are valid? What shape is this? Who else writes here?
const raw = localStorage.getItem("theme");
const theme = raw ? (JSON.parse(raw) as Theme) : "light";
```

That cast is a lie. The value may have been written by an older version of the app, edited by hand, synced from another device, or written by different code on the same origin. TypeScript cannot see any of it, so the failure surfaces somewhere else entirely.

Then the same code gets written again for the browser extension, and again for the mobile app, against three different APIs.

## Packages

| Package                                                   | Holds                                                                  |
| --------------------------------------------------------- | ---------------------------------------------------------------------- |
| [`@platform-storage/core`](packages/core)                 | The schema API, the storage engine, the adapter contract, the errors   |
| [`@platform-storage/web`](packages/web)                   | The `localStorage` and `sessionStorage` adapters                       |
| [`@platform-storage/webextension`](packages/webextension) | The `local`, `sync` and `session` area adapters                        |
| [`@platform-storage/react-native`](packages/react-native) | The AsyncStorage adapter                                               |
| [`@platform-storage/react`](packages/react)               | React hooks over any of them, on the client and across a server render |

Install core directly only when you are writing your own adapter. Each package's README documents what it adds; [`packages/core`](packages/core) documents the API they all share.

## Validation library

> [!NOTE]
> You may use any [Standard Schema](https://github.com/standard-schema/standard-schema) compliant validator of your choice.

Schemas are consumed through the specification, not through any one library, so [every validator that implements it](https://github.com/standard-schema/standard-schema?tab=readme-ov-file#what-schema-libraries-implement-the-spec) works here — Zod, Valibot and ArkType among them.

None of them is a dependency of this project, and core imports no validation library at runtime. The one you already use is the one that runs.

Your validator's own features carry through without being restated. `z.number().default(0)` answers for a key that holds nothing, and `z.enum(["light", "dark"]).catch("light")` absorbs a value that no longer matches, both directly from the schema.

> [!IMPORTANT]
> A schema has to accept its own output as input, because storage is a loop: what a write stores is what the next read validates again.

Nearly every schema qualifies. `z.string()`, `z.enum()` and `z.object()` each return what they took, and `z.coerce.number()` accepts anything at all.

A one-way transform does not. `z.string().transform(Number)` produces a number its own schema would reject, and that fails at runtime rather than at compile time: `set` is typed to the value the key holds, so passing the number is what the types ask for, and validation then refuses it with `StorageValidationError`.

Reach for `z.coerce.number()`, which accepts both sides. [`ROADMAP.md`](ROADMAP.md) tracks the per-key serializers that would lift the restriction.

## Development

```sh
pnpm install
pnpm build         # every package
pnpm test          # runtime and type-level tests
pnpm typecheck
pnpm lint
pnpm format
pnpm check-package # publint and Are The Types Wrong, on the packed tarballs
pnpm check-docs    # every published export against the documentation convention
pnpm knip          # unused files, exports and dependencies
pnpm changeset     # record a user-facing change
```

`examples/` holds a working application per platform — a Vite browser app, a Next.js server-rendered one, a WXT browser extension and an Expo app — each built on the same schema module, so a change can be seen running rather than only tested. [`examples/AGENTS.md`](examples/AGENTS.md) says how to run each one.

Conventions and repository-wide rules are in [AGENTS.md](AGENTS.md); the library's own boundaries, design decisions and traps are in [packages/AGENTS.md](packages/AGENTS.md). What is deliberately deferred is in [ROADMAP.md](ROADMAP.md), and the release process is in [RELEASING.md](RELEASING.md).

## License

MIT © SkorpionG
