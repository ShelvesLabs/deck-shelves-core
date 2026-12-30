import json
import re
import unittest
from pathlib import Path

from deck_shelves_backend.sanitizer import DECLARED, FIELDS, defaults, fields_of, sanitize

PACKAGE = Path(__file__).resolve().parents[1] / "deck_shelves_backend" / "sanitizer"
REFERENCE = Path(__file__).resolve().parents[2] / "test" / "fixtures" / "reference"
DEVICE = "00000000000000aa"


def reference(path: str):
    return json.loads((REFERENCE / path).read_text(encoding="utf-8"))


def reference_documents() -> dict[str, object]:
    documents = {}
    for path in sorted((REFERENCE / "inputs" / "settings").glob("*.json")):
        raw = json.loads(path.read_text(encoding="utf-8"))["document"]
        documents[path.stem] = raw["state"] if isinstance(raw, dict) and "state" in raw else raw
    return documents


def shelf(shelf_id: str, **fields):
    return {"id": shelf_id, "title": shelf_id, "source": {"type": "tab", "tab": "all"}, **fields}


def smart(shelf_id: str, **fields):
    return {"id": shelf_id, "title": shelf_id, "mode": "quick_play", **fields}


class Sanitizer(unittest.TestCase):
    def test_decoration_cards_keep_a_link_only_with_content(self):
        cards = [
            {"position": "x", "text": "a"},
            {"text": "t", "link": {"type": "app", "value": "440"}},
            {"image": "i.png", "text": "no"},
            {"position": 2, "link": {"type": "app", "value": "1"}},
            "nope",
        ]
        read = sanitize({"shelves": [shelf("s", syntheticCards=cards)]})["shelves"][0]
        self.assertEqual(
            read["syntheticCards"],
            [
                {
                    "position": 0,
                    "size": "normal",
                    "text": "t",
                    "link": {"type": "app", "value": "440"},
                },
                {"position": 0, "size": "normal", "image": "i.png"},
                {"position": 2, "size": "normal"},
            ],
        )

    def test_a_composite_child_keeps_only_its_readable_sort(self):
        children = [
            {"type": "tab", "tab": "a", "sort": "recent", "sortReverse": True},
            {"type": "tab", "tab": "b", "sort": 5, "sortReverse": "no"},
        ]
        source = {"type": "composite", "combine": "union", "sources": children}
        read = sanitize({"shelves": [shelf("s", source=source)]})["shelves"][0]["source"]
        self.assertEqual(
            read["sources"],
            [
                {"type": "tab", "tab": "a", "sort": "recent", "sortReverse": True},
                {"type": "tab", "tab": "b"},
            ],
        )

    def test_defaults_come_from_the_one_table(self):
        table = {name: rule["default"] for name, rule in FIELDS.items() if "default" in rule}
        self.assertEqual(sanitize({}), table)
        self.assertEqual(defaults(), table)
        self.assertIs(sanitize({})["enabled"], False)
        self.assertEqual(sanitize({"shelves": [shelf("s")]})["shelves"][0]["limit"], 20)
        for path in PACKAGE.glob("*.py"):
            with self.subTest(path=path.name):
                self.assertIsNone(re.search(r"\b20\b", path.read_text(encoding="utf-8")))

    def test_a_shelf_on_the_recent_tab_becomes_a_filter(self):
        doc = sanitize({"shelves": [shelf("s", source={"type": "tab", "tab": "recent"})]})
        self.assertEqual(
            doc["shelves"][0]["source"], {"type": "filter", "filter": {"sort": "recent"}}
        )
        newer = sanitize(
            {"schemaVersion": 4, "shelves": [shelf("s", source={"type": "tab", "tab": "recent"})]}
        )
        self.assertEqual(newer["shelves"][0]["source"], {"type": "tab", "tab": "recent"})

    def test_the_earlier_name_of_the_theme_setting_is_kept_below_version_3(self):
        earlier = sanitize({"schemaVersion": 2, "forceCssLoaderThemes": True})
        self.assertIs(earlier["forceCssLoaderThemes"], True)
        self.assertIs(earlier["forceThemeCss"], False)
        current = sanitize({"schemaVersion": 3, "forceThemeCss": True})
        self.assertIs(current["forceThemeCss"], True)

    def test_profile_and_saved_filter_fields_survive(self):
        profile = {
            "id": "p",
            "updatedAt": 5,
            "name": "Docked",
            "createdAt": "2026-09-01T10:00:00.000Z",
            "snapshot": {"enabled": True, "globalLogoSize": None},
            "trigger": {"mode": "any", "rules": [{"kind": "charging"}]},
            "hidden": True,
            "linkShelves": True,
        }
        saved = {"id": "f", "updatedAt": 6, "name": "Couch", "group": {"mode": "or", "items": []}}
        saved_smart = {
            "id": "ss",
            "updatedAt": 7,
            "name": "Short",
            "mode": "quick_play",
            "smartParams": {"maxMinutes": 30},
            "filterGroup": {"mode": "and", "items": []},
            "sort": ["recent"],
            "sortReverse": [True],
            "limit": 8,
            "visibleHours": [{"start": 9, "end": 12, "days": [1]}],
            "visibleDaysOfWeek": [0, 6],
            "visibility": {"mode": "all", "rules": [{"kind": "charging"}]},
        }
        doc = sanitize(
            {"profiles": [profile], "savedFilters": [saved], "savedSmartFilters": [saved_smart]}
        )
        self.assertEqual(doc["profiles"], [profile])
        self.assertEqual(doc["savedFilters"], [saved])
        self.assertEqual(doc["savedSmartFilters"], [saved_smart])

    def test_alerts_keep_their_target_and_drop_without_one(self):
        alert = {
            "id": "al_1",
            "updatedAt": 8,
            "name": "Deals",
            "enabled": False,
            "target": {"kind": "savedFilter", "id": "f"},
            "condition": {"filter": "installed"},
            "leaving": True,
        }
        dropped = [{"target": {"kind": "shelf", "id": "s"}}, {"id": "x", "target": {"kind": "tab"}}]
        doc = sanitize({"alerts": [alert, *dropped], "alertsEnabled": False})
        self.assertEqual(doc["alerts"], [alert])
        self.assertIs(doc["alertsEnabled"], False)
        self.assertEqual(
            sanitize({"alerts": [{**alert, "name": "n" * 90}]})["alerts"][0]["name"], "n" * 64
        )

    def test_field_conditions_and_composite_conditions_are_kept(self):
        condition = {
            "match": "any",
            "conditions": [
                {"field": "acme.length", "operator": "lessThan", "value": 5, "negate": True},
                {"field": "acme.tags", "operator": "has", "value": {"no": 1}},
                {
                    "filter": "priorityFilter",
                    "options": {"conditions": [{"filter": "installed"}, "bad"]},
                },
            ],
        }
        doc = {
            "schemaVersion": 3,
            "shelves": [shelf("s", source={"type": "filter", "filter": {"condition": condition}})],
        }
        kept = sanitize(doc)["shelves"][0]["source"]["filter"]["condition"]["conditions"]
        self.assertEqual(
            kept,
            [
                {"field": "acme.length", "operator": "lessThan", "value": 5, "negate": True},
                {"field": "acme.tags", "operator": "has"},
                {"filter": "priorityFilter", "options": {"conditions": [{"filter": "installed"}]}},
            ],
        )

    def test_clamps_unsets_and_caps_as_the_reference_does(self):
        doc = sanitize(reference_documents()["sanitizer-ranges"])
        earlier = reference("results/settings/sanitize/sanitizer-ranges.json")["sanitized"]
        for name in (
            "globalDescriptionScale",
            "globalLogoSize",
            "globalLogoTopOffset",
            "globalDescriptionHeight",
            "screensaverStartAfterSeconds",
            "screensaverDwellSeconds",
            "showcaseCardsPerShelf",
            "notificationsDisabledAreas",
        ):
            with self.subTest(field=name):
                self.assertEqual(doc[name], earlier[name])
        self.assertEqual(doc["screensaverLogoPosition"], "left")
        self.assertEqual(
            [s["title"] for s in doc["shelves"]],
            ["Shelf", "Shelf", "T" * 64, "Clock", "Visibility"],
        )
        self.assertEqual([s["limit"] for s in doc["shelves"]], [20, 100, 1, 20, 20])
        self.assertEqual(len(doc["shelves"][0]["id"]), 64)
        self.assertEqual(doc["shelves"][1]["logoSize"], 50)
        self.assertNotIn("logoPosition", doc["shelves"][1])
        self.assertEqual(
            sanitize({"smartShelves": [smart("m", title="   ")]})["smartShelves"][0]["title"],
            "Shelf",
        )

    def test_a_shelf_keeps_its_own_discount_badge_modes_only_when_known(self):
        modes = ["percent", "price", "both", "percent_price"]
        shelves = [shelf(m, discountBadgeMode=m, discountBadgeFocusMode=m) for m in modes]
        shelves.append(shelf("odd", discountBadgeMode="half", discountBadgeFocusMode=2))
        out = sanitize({"shelves": shelves, "smartShelves": [smart("m", discountBadgeMode="half")]})
        read = [
            (s.get("discountBadgeMode"), s.get("discountBadgeFocusMode")) for s in out["shelves"]
        ]
        self.assertEqual(read, [(m, m) for m in modes] + [(None, None)])
        self.assertEqual(out["smartShelves"][0]["discountBadgeMode"], "half")

    def test_both_kinds_keep_the_unlimited_flag_beside_the_limit(self):
        given = [True, False, 1, 0, "yes", 2, None]
        for name, make in (("shelves", shelf), ("smartShelves", smart)):
            rows = [make("unset", limit=30)]
            rows += [make(f"e{i}", limit=30, unlimited=v) for i, v in enumerate(given)]
            out = sanitize({name: rows})[name]
            flags = [row.get("unlimited") for row in out]
            self.assertEqual(flags, [None, True, False, True, False, None, None, None])
            self.assertEqual([row["limit"] for row in out], [30] * len(rows))
            self.assertNotIn("unlimited", out[0])

    def test_a_plugin_s_source_keeps_its_values_within_the_bounds(self):
        def params_of(params, **fields):
            source = {"type": "external", "sourceId": "acme.picks", "params": params, **fields}
            return sanitize({"shelves": [shelf("s", source=source)]})["shelves"][0]["source"]

        kept = {"flag": False, "few": 2.5, "text": "", "set": ["a", "b"], "none": []}
        bad = {"record": {"a": 1}, "null": None, "mixed": ["a", 1], "nan": float("nan"), "": 1}
        bad |= {"__proto__": 1, "n" * 41: 1, "long": "x" * 257, "many": ["a"] * 33}
        bad |= {"wide": ["x" * 65]}
        self.assertEqual(params_of(kept | bad)["params"], kept)
        for empty in ({}, bad, None, [], "x", 3):
            self.assertNotIn("params", params_of(empty))
        self.assertNotIn("params", params_of(kept, type="builtin"))

    def test_the_first_sixteen_values_are_the_ones_the_renderer_holds_first(self):
        names = [f"p{i}" for i in range(14)] + ["01", "4294967295", "20", "3", "4294967294"]
        source = {"type": "external", "sourceId": "a", "params": {name: 1 for name in names}}
        out = sanitize({"shelves": [shelf("s", source=source)]})["shelves"][0]["source"]["params"]
        self.assertEqual(list(out), ["3", "20", "4294967294", *names[:13]])

    def test_the_recap_s_shelf_keeps_its_type_and_year(self):
        shelves = [
            shelf("year", kind="rewind", year=2026),
            shelf("plain"),
            shelf("odd", kind="recap", year=2026.5),
            shelf("far", kind="rewind", year=12026),
            shelf("flag", kind="rewind", year=True),
        ]
        out = sanitize({"shelves": shelves})
        read = [(s.get("kind"), s.get("year")) for s in out["shelves"]]
        self.assertEqual(
            read,
            [("rewind", 2026), (None, None), (None, None), ("rewind", None), ("rewind", None)],
        )
        self.assertNotIn("kind", out["shelves"][1])
        self.assertEqual(sanitize(out), out)

    def test_a_random_hold_is_a_whole_number_of_hours_up_to_a_week(self):
        holds = [None, 0, 6, 500, -3, 2.5, "6"]
        shelves = [shelf(f"s{i}", randomHoldHours=h) for i, h in enumerate(holds)]
        smarts = [smart(f"m{i}", randomHoldHours=h) for i, h in enumerate(holds)]
        out = sanitize({"shelves": shelves, "smartShelves": smarts})
        expected = [None, 0, 6, 168, 0, 2, None]
        for kind in ("shelves", "smartShelves"):
            self.assertEqual([s.get("randomHoldHours") for s in out[kind]], expected)

    def test_profiles_without_what_they_need_are_dropped(self):
        doc = sanitize(reference_documents()["profiles-and-filters"])
        self.assertEqual([p["name"] for p in doc["profiles"]], ["Full", "Plain"])
        self.assertEqual(
            doc["profiles"][0]["trigger"],
            {"mode": "all", "rules": [{"kind": "timeWindow", "start": 20, "end": 23}]},
        )

    def test_a_visibility_tree_keeps_usable_rules_within_bounds(self):
        rules = [
            {"start": 1},
            {"kind": "k", "value": {"nested": True}},
            {"kind": "d", "days": list(range(40))},
        ]
        rules += [{"kind": f"r{i}"} for i in range(22)]
        tree = sanitize({"shelves": [shelf("s", visibility={"mode": "both", "rules": rules})]})[
            "shelves"
        ][0]["visibility"]
        self.assertEqual(tree["mode"], "any")
        self.assertEqual(len(tree["rules"]), 20)
        self.assertEqual(tree["rules"][0], {"kind": "k"})
        self.assertEqual(tree["rules"][1]["days"], list(range(32)))
        empty = sanitize({"shelves": [shelf("s", visibility={"mode": "all", "rules": [{"x": 1}]})]})
        self.assertNotIn("visibility", empty["shelves"][0])

    def test_the_per_account_record_is_kept_by_shape(self):
        buckets = {f"{i:016x}": {"shelves": [], "globalLogoSize": 90} for i in range(20)}
        buckets["NOT-A-KEY"] = {"shelves": []}
        record = sanitize(
            {"accountSettings": {"owner": "a" * 15, "mode": "private", "buckets": buckets}}
        )["accountSettings"]
        self.assertNotIn("owner", record)
        self.assertNotIn("mode", record)
        self.assertEqual(len(record["buckets"]), 16)
        self.assertEqual(set(record["buckets"]["0000000000000000"]), {"shelves"})
        self.assertIn("pinnedGames", fields_of("account"))

    def test_only_valid_clocks_are_kept(self):
        lists = {
            "shelves": [shelf(f"s{i}", updatedAt=c) for i, c in enumerate([-1, 2.7, "5", True])],
            "smartShelves": [
                smart(f"m{i}", updatedAt=c) for i, c in enumerate([-1, 2.7, "5", True])
            ],
            "profiles": [
                {"id": f"p{i}", "name": f"P{i}", "snapshot": {}, "updatedAt": c}
                for i, c in enumerate([-1, 2.7, "5", True])
            ],
        }
        doc = sanitize(lists)
        for name in lists:
            with self.subTest(list=name):
                self.assertEqual([e.get("updatedAt") for e in doc[name]], [None, 2, None, None])

    def test_never_raises_and_gives_the_defaults(self):
        for value in (None, [], "text", 3, True):
            with self.subTest(value=value):
                self.assertEqual(sanitize(value), defaults())
        wrong = {name: [{"wrong": 1}] for name in FIELDS} | {"shelves": "x", "profiles": 5}
        doc = sanitize(wrong)
        self.assertIs(doc["enabled"], False)
        self.assertEqual({k: v for k, v in doc.items() if k in defaults()}, defaults())

    def test_unknown_fields_are_kept_within_bounds(self):
        doc = sanitize(reference_documents()["unknown-fields"])
        unknown = [key for key in doc if key.startswith("unknownField")]
        self.assertEqual(unknown, [f"unknownField{i:02d}" for i in range(64)])
        self.assertNotIn("unknownHuge", doc)
        self.assertNotIn("k" * 65, doc)
        self.assertEqual(doc["shelves"][0]["shelfExtra"], {"a": 1})
        self.assertNotIn("visibility", doc["shelves"][0])
        self.assertEqual(doc["smartShelves"][0]["smartExtra"], [1, 2])
        self.assertNotIn("nan", sanitize({"nan": float("nan")}))

    def test_the_declaration_matches_the_table(self):
        self.assertEqual(set(DECLARED), set(FIELDS))

    def test_sanitizing_twice_changes_nothing(self):
        documents = list(reference_documents().items())
        for path in sorted((REFERENCE / "inputs" / "earlier" / "folders").rglob("settings*.json*")):
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
            documents.append((path.name, raw.get("state", raw)))
        for name, document in documents:
            with self.subTest(document=name):
                once = sanitize(document)
                self.assertEqual(sanitize(json.loads(json.dumps(once))), once)

    def test_malformed_values_never_remove_an_entity(self):
        base = {
            "shelves": [shelf(f"s{i}") for i in range(5)],
            "smartShelves": [smart(f"m{i}") for i in range(3)],
        }
        broken = [
            {"limit": 500, "sort": 7, "title": {"x": 1}, "logoSize": "big"},
            {"source": "nowhere", "visibility": [1], "enabled": None},
            {"source": {"type": "composite", "combine": "union", "sources": "x"}},
        ]
        for fields in broken:
            with self.subTest(fields=fields):
                doc = json.loads(json.dumps(base))
                doc["shelves"][2].update(fields)
                doc["smartShelves"][1].update(
                    {"filterGroup": {"items": {"type": "installed"}}, **fields}
                )
                out = sanitize(doc)
                self.assertEqual((len(out["shelves"]), len(out["smartShelves"])), (5, 3))

    def test_a_source_s_own_pick_is_kept_only_inside_a_composite(self):
        children = [
            {"type": "tab", "tab": "a", "sort": "recent", "sortReverse": True, "limit": 3},
            {"type": "tab", "tab": "b", "sort": "manual", "manualOrder": [7, 3, "x"], "limit": 0},
            {"type": "tab", "tab": "c", "sort": ["playtime", "alphabetical"], "limit": -1},
            {"type": "tab", "tab": "d", "sort": "", "limit": 2.5},
        ]
        post_filter = {
            "match": "all",
            "conditions": [{"filter": "genres", "options": {"genres": ["RPG"]}}],
        }
        source = {
            "type": "composite",
            "combine": "union",
            "sources": children,
            "postFilter": post_filter,
        }
        flat = {"type": "tab", "tab": "x", "limit": 3, "postFilter": post_filter}
        doc = sanitize(
            {"schemaVersion": 3, "shelves": [shelf("s", source=source), shelf("t", source=flat)]}
        )
        read = doc["shelves"][0]["source"]
        self.assertEqual(read["postFilter"], post_filter)
        self.assertEqual(
            [
                [c.get(k) for k in ("sort", "sortReverse", "limit", "manualOrder")]
                for c in read["sources"]
            ],
            [
                ["recent", True, 3, None],
                ["manual", None, None, [7, 3]],
                [["playtime", "alphabetical"], None, None, None],
                [None, None, 2.5, None],
            ],
        )
        self.assertEqual(doc["shelves"][1]["source"], {"type": "tab", "tab": "x"})

    def test_a_smart_shelf_on_an_unknown_recipe_is_kept(self):
        doc = sanitize(reference_documents()["invalid-field"])
        self.assertEqual(
            [m["mode"] for m in doc["smartShelves"]], ["quick_play", "no_such_mode", "rediscover"]
        )
        reference_kept = reference("results/settings/sanitize/invalid-field.json")["sanitized"]
        self.assertEqual([m["id"] for m in reference_kept["smartShelves"]], ["m-1", "m-2", "m-3"])

    def test_no_field_is_added_and_no_null_is_left(self):
        raw = reference_documents()["nulls-from-backend"]
        doc = sanitize(raw)
        self.assertEqual(set(doc) - set(raw) - set(defaults()), set())
        for name in ("activeProfileName", "cloudSyncLastSyncedAt", "globalLogoSize"):
            self.assertNotIn(name, doc)
        self.assertTrue({"logoSize", "enableLogo", "sort"}.isdisjoint(doc["shelves"][0]))
        self.assertTrue({"limit", "logoPosition"}.isdisjoint(doc["smartShelves"][0]))

    def test_conditions_of_version_three_are_kept(self):
        negated = {"filter": "installed", "negate": True}
        group = {
            "match": "any",
            "conditions": [negated, {"filter": "tag", "options": {"tag": "x"}}],
        }
        child = {"type": "tab", "tab": "all", "childFilter": group}
        source = {"type": "composite", "combine": "union", "sources": [child]}
        doc = {
            "schemaVersion": 3,
            "shelves": [
                shelf(
                    "s", source={"type": "filter", "filter": {"condition": group, "sort": "recent"}}
                ),
                shelf("t", source=source),
            ],
            "smartShelves": [smart("m", condition={"match": "all", "conditions": []})],
            "savedFilters": [
                {"id": "f", "name": "F", "condition": negated},
                {"id": "g", "name": "G"},
            ],
            "savedSmartFilters": [
                {"id": "ss", "name": "S", "mode": "quick_play", "condition": group}
            ],
        }
        once = sanitize(doc)
        self.assertEqual(sanitize(once), once)
        self.assertEqual(once["shelves"][0]["source"]["filter"]["condition"], group)
        self.assertEqual(once["shelves"][1]["source"]["sources"][0]["childFilter"], group)
        self.assertEqual(once["smartShelves"][0]["condition"], {"match": "all", "conditions": []})
        self.assertEqual([f["id"] for f in once["savedFilters"]], ["f", "g"])
        self.assertEqual(once["savedSmartFilters"][0]["condition"], group)
        flags = sanitize(
            {
                "schemaVersion": 3,
                "smartShelves": [
                    smart(
                        "m",
                        condition={
                            "match": "all",
                            "negate": 1,
                            "conditions": [{"filter": "a", "negate": 0}, {"type": "hidden"}],
                        },
                    )
                ],
            }
        )
        self.assertEqual(
            flags["smartShelves"][0]["condition"],
            {
                "match": "all",
                "conditions": [{"filter": "a"}],
                "negate": True,
            },
        )


class GameLists(unittest.TestCase):
    def entry(self, game_list: str, app_id, **fields):
        prefix = {"pinnedGames": "pin:", "gameQueue": "queue:", "gameTags": "tags:"}[game_list]
        base = {
            "id": f"{prefix}{app_id}",
            "appId": app_id,
            "rank": 1,
            "updatedAt": 10,
            "deviceId": DEVICE,
        }
        if game_list == "gameTags":
            del base["rank"]
            base["tags"] = ["Story"]
        return {**base, **fields}

    def test_malformed_entries_are_dropped_and_caps_kept(self):
        pinned = [
            self.entry("pinnedGames", 440, deviceId=None),
            {**self.entry("pinnedGames", 440), "id": "pin:441"},
            self.entry("pinnedGames", 0),
            self.entry("pinnedGames", 442, rank="1"),
            self.entry("pinnedGames", 443, rank=2),
            self.entry("pinnedGames", 444, rank=1),
            self.entry("pinnedGames", 443, rank=9),
        ]
        tags = [self.entry("gameTags", 5, tags=["  Story ", "story", "Comfort", "", "x" * 50])]
        doc = sanitize({"pinnedGames": pinned, "gameTags": tags})
        self.assertEqual(
            [(e["appId"], e["rank"]) for e in doc["pinnedGames"]], [(444, 1), (443, 2)]
        )
        self.assertEqual(doc["gameTags"][0]["tags"], ["Story", "Comfort", "x" * 40])
        many = sanitize({"gameQueue": [self.entry("gameQueue", i + 1, rank=i) for i in range(250)]})
        self.assertEqual([e["appId"] for e in many["gameQueue"]], list(range(1, 201)))
        tagged = [
            self.entry("gameTags", i + 1, updatedAt=i, tags=[f"t{j}" for j in range(4)])
            for i in range(320)
        ]
        kept = sanitize({"gameTags": tagged})["gameTags"]
        self.assertEqual(len(kept), 250)
        self.assertEqual(kept[0]["appId"], 71)


CONDITION = {"filter": "installed"}
PREVIEW_SOURCES = {
    "collection": {"type": "collection", "collectionId": "favorite"},
    "tab": {"type": "tab", "tab": "installed"},
    "wishlist": {"type": "wishlist"},
    "store": {"type": "store"},
    "filter": {"type": "filter", "filter": {"condition": CONDITION}},
    "composite": {"type": "composite", "sources": [{"type": "tab", "tab": "all"}]},
    "smart": {"type": "smart", "mode": "quick_play"},
}


def saved(filter_id: str, **fields):
    return {"id": filter_id, "name": filter_id, "condition": CONDITION, **fields}


class SavedFilterFields(unittest.TestCase):
    def test_the_description_is_cut_and_only_four_preview_kinds_are_kept(self):
        child = {**PREVIEW_SOURCES["store"], "childFilter": CONDITION}
        doc = sanitize(
            {
                "schemaVersion": 3,
                "savedFilters": [
                    saved("long", description="d" * 250),
                    saved("blank", description="   "),
                    *(saved(kind, source=s) for kind, s in PREVIEW_SOURCES.items()),
                    saved("child", source=child),
                ],
            }
        )
        by_id = {f["id"]: f for f in doc["savedFilters"]}
        self.assertEqual(by_id["long"]["description"], "d" * 200)
        self.assertNotIn("description", by_id["blank"])
        for kind in ("collection", "tab", "wishlist", "store"):
            self.assertEqual(by_id[kind]["source"], PREVIEW_SOURCES[kind])
        for kind in ("filter", "composite", "smart"):
            self.assertNotIn("source", by_id[kind])
        self.assertEqual(by_id["child"]["source"], PREVIEW_SOURCES["store"])
        self.assertEqual(sanitize(doc), doc)


if __name__ == "__main__":
    unittest.main()
