# Deck Shelves core

`@deck-shelves/core` is the implementation the official Deck Shelves editions share: the part of the
plugin that does not depend on where it runs. Each edition passes it the ports it fills for its place
and ships it in its own build, next to the Python backend in `backend/`.

It is published for those editions alone. It is not a framework for other plugins or editions, and
no other consumer is supported: its entries hold what the official editions use, and they change
when the editions do. Plugins reach Deck Shelves through its public API, `@deck-shelves/api`. The
MIT license still lets anyone read, change and reuse the code.

It holds the settings document and its store, the user's state (accounts, profiles and their
triggers, snapshots, sync, the game lists), the shelves over `@santojon/resolver` with the game
fields, filter types and sort keys of `@open-gaming-tools/game-criteria`, the visibility rules and
the Home's order, the screens, the runtime of the public API, and the panel's notice. It is tested
against reference data of the 3.x line in `test/fixtures/reference`.

| Entry | What an edition takes from it |
| --- | --- |
| `.` | The types of the ports, their errors, the hosts the Network port may reach, the settings reader and the ids the editors know |
| `./integrations` | The start over the ports, the ports version and their kit, the registry the plugin's running copies share |
| `./presentation` | The screens the start draws, their facade, the languages and the plugin's icon; the only entry that loads React and the UI library |
| `./reference`, `./reference/fixtures/*` | The reference world and its files, for an edition's tests |
| `./texts/*` | The screens' catalogs, one JSON per language |

## Install

Releases come out on the `next` tag until the first stable one. The API and the UI library are
peers, and they come from `next` too:

```sh
pnpm add @deck-shelves/core@next @deck-shelves/api@next @shelveslabs/ui@next
```

React 18 or newer is a peer as well; an edition uses the one its place gives it.

## Build

`@deck-shelves/api` and `@shelveslabs/ui` are built from their repositories. Build them first,
then:

```sh
pnpm install
pnpm check   # Biome, types, client-globals and places checks, tests, backend tests
pnpm build
```

## Backend

`backend/deck_shelves_backend` is a Python package on the standard library alone (3.11 or newer).
The npm package carries it and the catalogs in `texts/`, and an edition copies both from the
installed package next to its own backend entry. Its `__version__` is the npm package's, which
`npm version` writes to both. Its `request` method sends a plain GET only to the hosts in
`NETWORK_HOSTS`, with TLS verified, follows no redirect and gives up past ten seconds or one
mebibyte; an edition binds its Network port to it. `pnpm check` runs its tests with `python3`; ruff
runs with uv:

```sh
cd backend
uv run ruff check
uv run ruff format --check
```

## Theme

The screens bring their own stylesheet: the plugin's `--ds-*` names over the `--sh-*` tokens of
`@shelveslabs/ui`, under `:where(:root)` so a theme that sets `--ds-*` keeps winning. A theme adapter
selects by these data attributes, which keep their names and values from release to release while
class names may change:

| Attribute | On |
| --- | --- |
| `data-ds-client-recents` | The Home area: `shown`, `filled` or `hidden`, as the client's recents row is |
| `data-ds-recents` | The row standing in the hidden recents row's place |
| `data-ds-card` | Each card: `game`, `refresh`, `more` or `decoration` |
| `data-ds-installed` | A game card while the game is installed |
| `data-ds-part` | The hero's label (`hero-label`) and its logo (`hero-logo`) |

## License

MIT (`LICENSE`). Where the code comes from: `PROVENANCE.md`.
