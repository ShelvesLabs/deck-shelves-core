# Reference data

What the 3.x line of Deck Shelves does with a set of invented inputs, for the parity tests of the
core: the same inputs through the core must give the same results.

## What the results cover

The 3.x modules ran on the files in `inputs/`: the settings model with the store's reader
and migrations, stamping, the category operations and the merge across devices; the filters, the
sorts and the source resolver with its smart shelves and built-in sources; the profile controller
and trigger resolution; settings per account; the game lists and usage statistics; and the
backend's settings sanitizer. The results fix what would otherwise vary:

- the clock at 2026-10-15T15:00:00Z (a Thursday), time zone UTC, collation en-US;
- a Deck-like platform, and a random source seeded per case from the case's name;
- online features off: no catalog, price, wishlist or store data beyond `ds-price-cache-v1`,
  except in the online cases, which run the release's online store and store details over an
  invented store.

Where the Steam client would be read (the library, collections, tabs, friends' activity, the
device's readings), an invented world answers instead, from `inputs/library.json` and the cases.
For the rules in `rules.json`, the modules that hold the device's readings run as they are, over a
client and a backend that answer as each case says.
The world also gives the store's tags of each app with the client's name of each tag, the library
folder of each installed Steam app (the internal one unless the app names its own; a card counts
as external), and the shortcuts a launcher streams from the cloud. What only the client provides
beyond that (launch counts, achievements, store categories by id, VR support, family sharing,
launch options) is absent, so the filters and sorts built on it show their behavior without that
data.

A settings key the core renamed appears in the results under its new name, as the core's
migration writes it; the inputs keep the name the 3.x line used.

`manifest.json` lists the conditions above and the SHA-256 of every file, and a test
fails when any file changes.

## Inputs

| File | What it holds |
|---|---|
| `library.json` | 31 apps (25 Steam apps of every kind, 6 shortcuts), collections, a tab, friends' activity, launcher games, shortcut tags, streamed shortcuts, the store's tags and other plugins' providers |
| `device-records.json` | The renderer records the game lists and the price filters read, and the session queue |
| `settings/*.json` | Settings documents: before schema versions, versions 1 to 3, malformed and out of range |
| `stamping.json`, `migrations.json`, `categories.json`, `sync-merge.json` | Cases for the settings operations |
| `filters.json`, `sorts.json`, `sources.json` | Filter groups for every filter type, every sort key and manual orders, a resolver call for every source kind |
| `online.json` | An invented store (search results by query, each app's details, a wishlist) and wishlist and store shelves with settings, child filters, owned-games options and the network down; friends recipe shelves, each over friends' activity of its own that names games outside the library |
| `online-details.json` | A second invented store (each app's details, reviews and screenshots, the app a search finds for a shortcut's name), shelves sorted by metacritic, review score and release or on the system's compatibility, and the games whose short descriptions and screenshots are asked |
| `profiles.json`, `triggers.json` | A script of profile actions on one document, and trigger cases with their context readings |
| `rules.json` | Rule trees and smart shelves' hours, with what the client and the backend answer and the times to judge them at |
| `accounts.json` | Documents and account keys for settings per account, and salts with account ids |
| `earlier/` | Folders, renderer records and a roaming copy shaped as the 3.4.x line leaves them, and shelves sorted at random shown at given times, with the plugin's start or the Refresh card between |

An app in `library.json` names what a library reader reports: `kind` (game, software, tool, demo,
dlc, music, video or shortcut), the `installed`, `favorite`, `hidden` and `updatePending` flags, a
`status`, the play and store times in ISO 8601, `playtimeMinutes`, the compatibility ratings, the
controller support, the size, the review scores, the studio, store categories, the achievement
percentage and where it is installed (`libraryId`, and `libraryCategory`: `internal`, `sd` for the
card, `external` or `network`).

In `earlier/folders`, `canonical` is the line's own folder, `place` the folder of a copy that ran
elsewhere, `flat` a record from before the wrapper and `unreadable` a folder whose record does not
parse. Snapshots are `backups/settings-<date>-<time>[-<kind>].json`, `-corrupt` marks a quarantined
copy, `.tmp` a temporary file, and `account.json` holds the salt.

## Results

| File | What it holds |
|---|---|
| `settings/model.json` | The schema version, the defaults, the field classes and the categories |
| `settings/read/` | Per document: whether it validates, the first issues, the reader's document and whether reading it again changes it |
| `settings/sanitize/` | Per document: the sanitizer's document, whether sanitizing again changes it, and the sanitizer's document for the reader's |
| `settings/round-trip/` | Per document: the reader's document after the sanitizer, and the fields that differ from the first read |
| `settings/stamping.json`, `migrations.json`, `categories.json`, `sync-merge.json` | The result of each case |
| `filters.json` | The app ids each group keeps, in library order |
| `sorts.json` | The order of every sort case and manual order |
| `sources.json` | The app ids each resolver call returns, and the total it reported when it did |
| `online.json` | The app ids each online case returns |
| `online-details.json` | The app ids each store details case returns, each short description asked (null for none) and the screenshots of each game asked |
| `profiles/actions.json` | After each step: the result, the saves, the safety snapshot asked for, notices and the document's profile fields; the export files |
| `profiles/triggers.json` | Per case: whether each candidate matches, the resolved profile and the next clock flip |
| `rules.json` | Per tree and time: whether it holds as a shelf's rules and as a trigger, and the next hour its answer flips; per smart shelf, whether the Home and the side menu show it, and the next flip |
| `accounts.json` | The decision per case, the document after each move, and the keys |
| `earlier/records.json`, `earlier/sanitized.json` | The reader's and the sanitizer's document for each file of the earlier folders |
| `earlier/device-records.json` | The game lists and the usage summary read from the earlier records |
| `earlier/random.json` | Each showing's order and the random orders the line kept after each step |

Lists of app ids keep the order returned. Profile ids are random (the seeded source fixes them here), so compare profiles by name.
