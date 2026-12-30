# Recorded data

What the core gives for the reference's cases and for a document with both kinds of shelves, kept
as data. The tests in `test/recorded/` compare what they get with these files, text for text.

| File | What it holds |
|---|---|
| `inputs/both-kinds.json` | A document with shelves and smart shelves over the reference world: every kind of source, a smart shelf with every field, an id both lists hold, saved filters, a profile and an alert on each kind of target |
| `inputs/unlimited.json` | A shelf and a smart shelf with the `unlimited` flag on beside their limits |
| `inputs/source-params.json` | A shelf on a plugin's source with the values set for its parameters, and a combined shelf with one among its sources |
| `unlimited-0.2.4.json` | That document through release 0.2.4, which has no such flag: how many games each row shows, both lists as its store saves them after a rename and as its backend keeps them |
| `sources.json` | Each source case of the reference resolved from its entry: what it asks the Engine, the state and the ids |
| `shown.json` | The same cases shown from a document that stores the entry, up to the first result |
| `online.json` | The online cases of the reference: what each asks the Engine, the state and the ids |
| `recipes.json` | What a smart shelf asks its recipes, and how often within its interval |
| `home.json` | The Home over the document with both kinds, at four times, docked and not: the rows in order, the smart shelves shown, the pins, the collapses and the hours it turns at |
| `home-documents.json` | The same for each settings document of the reference |
| `commands.json` | Each shelf command given to both kinds: its answer, its events and the lists it leaves |
| `alerts.json` | Each alert of the document with both kinds: its request, its signature, what the request reads and what a check gives |
| `api.json` | Both lists and shelf results as a plugin reads them, and which list's listener hears a rename |
| `documents/` | Each settings document of the reference, the profiles' document and the one with both kinds: as the store saves it after a command to each kind, as the backend keeps it and as an export holds it |
| `merge.json` | The merge cases of the reference, and the document with both kinds merged with another device's copy |
| `profile.json` | A profile's snapshot of the document with both kinds, and the document after the profile is applied |

The rules and the profile triggers of the reference have their results in `../reference/results/`.

To write the files again from what the core gives now, all but `unlimited-0.2.4.json`, which only that
release gives:

```sh
pnpm exec vitest run test/recorded -u
```
