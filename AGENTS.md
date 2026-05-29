- To regenerate the JavaScript SDK, run `./packages/sdk/js/script/build.ts`.
- The default branch in this repo is `dev`.
- Local `main` ref may not exist; use `dev` or `origin/dev` for diffs.

## Private Fork Workflow

This checkout is the `ouroboros-audio/opencode` fork. The working integration branch is `private/dev`.

Remote roles:

- `origin` is the private fork at `https://github.com/ouroboros-audio/opencode.git`.
- `upstream` is the source repository at `https://github.com/anomalyco/opencode.git`.
- Treat `upstream/dev` as the source branch to sync from.

Branch policy:

- Keep `private/dev` as the private integration branch for local builds and installs.
- Do not rebase `private/dev` unless the user explicitly asks. Sync upstream with a merge from `upstream/dev`.
- Put separable feature work on feature branches first, then merge those branches into `private/dev`.
- Preserve feature branches if they may become pull requests upstream.
- Before judging branch state, run `git fetch --all --prune`.
- Use `git rev-list --left-right --count private/dev...upstream/dev` to see private commits vs upstream commits.
- Use `git rev-list --left-right --count private/dev...origin/private/dev` to see local unpublished commits on the fork.

Current private differences on `private/dev` include:

- Private/local build cleanup support.
- Desktop menu and shortcut support for opening the opencode config file.
- Parallel web search enabled by default at runtime.
- A prompt composer web search toggle that persists its state and sends `tools.websearch` per prompt.

After merging upstream or changing desktop/app behavior:

- Run focused package checks from package directories, not from the repo root.
- At minimum for desktop-facing app changes, run `bun typecheck` in `packages/app`, `packages/opencode`, and `packages/desktop` when those packages are affected.
- Run focused tests for touched behavior when available.
- Rebuild the desktop app from `packages/desktop` before installing.
- If installing locally on macOS, replace `/Applications/OpenCode.app` with the packaged app and verify it still launches.

Do not treat a locally installed app as proof that the branch is saved. Commit the source changes first, then build and install from the committed branch state.

## Commits and PR Titles

Use conventional commit-style messages and PR titles: `type(scope): summary`.

Valid types are `feat`, `fix`, `docs`, `chore`, `refactor`, and `test`. Scopes are optional; use the affected package or area when helpful, e.g. `core`, `opencode`, `tui`, `app`, `desktop`, `sdk`, or `plugin`.

Examples: `fix(tui): simplify thinking toggle styling`, `docs: update contributing guide`, `chore(sdk): regenerate types`.

## Style Guide

### General Principles

- Keep things in one function unless composable or reusable
- Do not extract single-use helpers preemptively. Inline the logic at the call site unless the helper is reused, hides a genuinely complex boundary, or has a clear independent name that improves the caller.
- Avoid `try`/`catch` where possible
- Avoid using the `any` type
- Use Bun APIs when possible, like `Bun.file()`
- Rely on type inference when possible; avoid explicit type annotations or interfaces unless necessary for exports or clarity
- Prefer functional array methods (flatMap, filter, map) over for loops; use type guards on filter to maintain type inference downstream
- In `src/config`, follow the existing self-export pattern at the top of the file (for example `export * as ConfigAgent from "./agent"`) when adding a new config module.

Reduce total variable count by inlining when a value is only used once.

```ts
// Good
const journal = await Bun.file(path.join(dir, "journal.json")).json()

// Bad
const journalPath = path.join(dir, "journal.json")
const journal = await Bun.file(journalPath).json()
```

### Destructuring

Avoid unnecessary destructuring. Use dot notation to preserve context.

```ts
// Good
obj.a
obj.b

// Bad
const { a, b } = obj
```

### Variables

Prefer `const` over `let`. Use ternaries or early returns instead of reassignment.

```ts
// Good
const foo = condition ? 1 : 2

// Bad
let foo
if (condition) foo = 1
else foo = 2
```

### Control Flow

Avoid `else` statements. Prefer early returns.

```ts
// Good
function foo() {
  if (condition) return 1
  return 2
}

// Bad
function foo() {
  if (condition) return 1
  else return 2
}
```

### Complex Logic

When a function has several validation branches or supporting details, make the main function read as the happy path and move supporting details into small helpers below it.

```ts
// Good
export function loadThing(input: unknown) {
  const config = requireConfig(input)
  const metadata = readMetadata(input)
  return createThing({ config, metadata })
}

function requireConfig(input: unknown) {
  ...
}
```

- Keep helpers close to the code they support, below the main export when that improves readability.
- Do not over-abstract simple expressions into many single-use helpers; extract only when it names a real concept like `requireConfig` or `readMetadata`.
- Do not return `Effect` from helpers unless they actually perform effectful work. Synchronous parsing, validation, and option building should stay synchronous.
- Prefer Effect schema helpers such as `Schema.UnknownFromJsonString` and `Schema.decodeUnknownOption` over manual `JSON.parse` wrapped in `Effect.try` when parsing untrusted JSON strings.
- Add comments for non-obvious constraints and surprising behavior, not for obvious assignments or control flow.

### Schema Definitions (Drizzle)

Use snake_case for field names so column names don't need to be redefined as strings.

```ts
// Good
const table = sqliteTable("session", {
  id: text().primaryKey(),
  project_id: text().notNull(),
  created_at: integer().notNull(),
})

// Bad
const table = sqliteTable("session", {
  id: text("id").primaryKey(),
  projectID: text("project_id").notNull(),
  createdAt: integer("created_at").notNull(),
})
```

## Testing

- Avoid mocks as much as possible
- Test actual implementation, do not duplicate logic into tests
- Tests cannot run from repo root (guard: `do-not-run-tests-from-root`); run from package dirs like `packages/opencode`.

## Type Checking

- Always run `bun typecheck` from package directories (e.g., `packages/opencode`), never `tsc` directly.
