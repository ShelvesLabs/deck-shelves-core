# Deck Shelves core

`@deck-shelves/core` is the part of Deck Shelves that does not depend on where it runs. Each edition
of the plugin passes it the ports it fills for its place and ships it in its own build, next to the
Python backend in `backend/`.

It holds the settings document and its store: they read the 3.x disk format, turn filters into
condition trees at schema 3, and are tested against reference data of the 3.x line in
`test/fixtures/reference`.

## Build

`@deck-shelves/api` and `@shelveshub/ui` are built from the `deck-shelves-api` and `ui`
repositories. Build both first, then:

```sh
pnpm install
pnpm check   # Biome, types, client-globals and places checks, tests, backend tests
pnpm build
```

## Usage

```ts
import { createSettingsStore } from "@deck-shelves/core";

const settings = createSettingsStore({
  backend,
  storage,
  environment,
  log,
  isActingCopy: () => true,
  deviceId: () => deviceId,
});
settings.subscribe((doc) => render(doc));
await settings.start();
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
