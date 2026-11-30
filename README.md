# Deck Shelves core

`@deck-shelves/core` is the part of Deck Shelves that does not depend on where it runs. Each edition
of the plugin passes it the ports it fills for its place and ships it in its own build, next to the
Python backend in `backend/`.

It holds the settings document and its store, the user's state (accounts, profiles and their
triggers, snapshots, sync, the game lists), the shelves over `@shelveslabs/resolver`, the
visibility rules and the Home's order, the runtime of the public API, and the panel's notice. It is
tested against reference data of the 3.x line in `test/fixtures/reference`.

Three entries: `.` for the domain and its types, `./integrations` for the start over the ports and
the port kit, and `./presentation` for the screens' facade. Only `./presentation` may load React and
the UI library.

## Build

`@shelveslabs/resolver`, `@deck-shelves/api` and `@shelveshub/ui` are built from their
repositories. Build them first, then:

```sh
pnpm install
pnpm check   # Biome, types, client-globals and places checks, tests, backend tests
pnpm build
```

## Usage

```ts
import { startCore } from "@deck-shelves/core/integrations";
import { presentation } from "@deck-shelves/core/presentation";

const start = startCore(ports, { host: globalThis, pluginVersion });
const facade = presentation(start, ports); // what the screens read and call
// ...
await start.teardown();
```

## Backend

`backend/` is a Python package on the standard library alone (3.11 or newer). `pnpm check` runs its
tests with `python3`; ruff runs with uv:

```sh
cd backend
uv run ruff check
uv run ruff format --check
```

## Theme

`src/theme.css` maps the plugin's `--ds-*` names to the `--sh-*` tokens of `@shelveshub/ui`, so the
plugin's rules and user themes written against them keep working, and passes `--ds-accent-gradient`
to the switches under the plugin's root only. Load it after the library's tokens:

```css
@import "@shelveshub/ui/tokens.css";
@import "@shelveshub/ui/base.css";
@import "./theme.css";
```

## License

MIT (`LICENSE`). Where the code comes from: `PROVENANCE.md`.
