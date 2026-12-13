import asyncio
import hashlib
import json
import os
import re
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from deck_shelves_backend.methods import settings_methods

FOLDERS = (
    Path(__file__).resolve().parents[2]
    / "test"
    / "fixtures"
    / "reference"
    / "inputs"
    / "earlier"
    / "folders"
)


class Host:
    def __init__(self, root: Path, earlier: list[str]):
        self.root = root
        self.earlier = earlier

    def settings_folder(self):
        return str(self.root / "own")

    def earlier_folders(self):
        return self.earlier

    def shared_folder_allowed(self):
        return False

    def environment(self):
        return {"DECK_SHELVES_SETTINGS_DIR": str(self.root / "earlier" / "canonical")}

    def platform(self):
        return "linux"

    def home(self):
        return str(self.root / "home")

    def pid(self):
        return 4242

    def log(self, level, message):
        pass


def digest(folder: Path) -> dict[str, str]:
    return {
        str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in folder.rglob("*") if p.is_file()
    }


class EarlierImport(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        shutil.copytree(FOLDERS, self.root / "earlier")
        self.before = digest(self.root / "earlier")

    def tearDown(self):
        self.tmp.cleanup()

    def start(self, earlier=("place", "flat", "unreadable"), fixture_build=False):
        host = Host(self.root, [str(self.root / "earlier" / name) for name in earlier])
        methods, store = settings_methods(host, fixture_build=fixture_build)
        store.start()
        return methods, store

    def call(self, methods, name, *args):
        return asyncio.run(getattr(methods, name)(*args))

    def test_imports_the_highest_revision_with_its_snapshots_and_salt_once(self):
        methods, store = self.start()
        state = store.read()
        self.assertEqual(
            state["shelves"][0]["id"],
            json.loads((self.root / "earlier" / "place" / "settings.json").read_text())["state"][
                "shelves"
            ][0]["id"],
        )
        self.assertNotIn("hubConfig", state)
        snapshots = sorted(p.name for p in (self.root / "own" / "backups").iterdir())
        imported = [n for n in snapshots if re.search(r"-import(-\d{3})?\.json$", n)]
        self.assertEqual(len(imported), 4)
        salt = json.loads((self.root / "own" / "account.json").read_text())["salt"]
        self.assertEqual(salt, "0123456789abcdef0123456789abcdef")
        marker = self.call(methods, "earlier_import_marker")
        self.assertEqual(marker["rev"], 42)
        self.assertEqual(marker["copied"], {"document": True, "snapshots": 4, "salt": True})
        self.assertEqual(digest(self.root / "earlier"), self.before)
        (self.root / "own" / "settings.json").unlink()
        store.start()
        self.assertEqual(
            sorted(p.name for p in (self.root / "own" / "backups").iterdir()), snapshots
        )

    def test_keeps_the_earlier_snapshots_as_the_same_files_and_copies_where_it_cannot(self):
        self.start()
        own = sorted((self.root / "own" / "backups").glob("settings-*-import*.json"))
        earlier = {p.stat().st_ino for p in (self.root / "earlier").glob("*/backups/settings-*")}
        self.assertTrue(own and all(p.stat().st_ino in earlier for p in own))
        self.assertEqual(digest(self.root / "earlier"), self.before)
        shutil.rmtree(self.root / "own")
        with mock.patch("os.link", side_effect=OSError("no links here")):
            self.start()
        copies = sorted((self.root / "own" / "backups").glob("settings-*-import*.json"))
        self.assertEqual([p.name for p in copies], [p.name for p in own])
        self.assertTrue(all(p.stat().st_ino not in earlier for p in copies))

    def test_imported_snapshots_keep_the_times_the_earlier_line_lists(self):
        earlier = sorted((self.root / "earlier").glob("*/backups/settings-*.json"))
        days_ago = 1_791_000_000
        for n, path in enumerate(earlier):
            os.utime(path, (days_ago + n * 3_600, days_ago + n * 3_600))
        kept = {days_ago + n * 3_600 for n, p in enumerate(earlier) if "-corrupt" not in p.name}
        methods, _ = self.start()
        listed = self.call(methods, "list_backups")["backups"]
        imported = [entry for entry in listed if "-import" in entry["name"]]
        self.assertEqual({entry["mtime"] for entry in imported}, kept)
        for entry in imported:
            stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime(entry["mtime"]))
            self.assertTrue(entry["name"].startswith(f"settings-{stamp}-import"))

    def test_gives_the_earlier_record_s_time_in_milliseconds(self):
        methods, _ = self.start()
        marker = self.call(methods, "earlier_import_marker")
        self.assertEqual(marker["updatedAt"], 1_791_600_000_000)
        self.assertEqual(self.call(methods, "earlier_settings")["updatedAt"], 1_791_600_000_000)

    def test_falls_back_to_a_previous_copy_and_marks_even_when_nothing_is_found(self):
        methods, _ = self.start(earlier=("unreadable",))
        self.assertEqual(self.call(methods, "earlier_import_marker")["source"], "record")
        shutil.rmtree(self.root / "earlier" / "canonical")
        shutil.rmtree(self.root / "own")
        methods, _ = self.start(earlier=("unreadable",))
        self.assertEqual(self.call(methods, "earlier_import_marker")["source"], "previous")
        shutil.rmtree(self.root / "own")
        methods, _ = self.start(earlier=())
        self.assertEqual(self.call(methods, "earlier_import_marker")["copied"]["document"], False)

    def test_a_fixture_build_neither_imports_nor_marks_so_a_later_build_still_does(self):
        methods, store = self.start(fixture_build=True)
        self.assertEqual(store.read()["shelves"], [])
        self.assertIsNone(self.call(methods, "earlier_import_marker"))
        self.assertEqual(
            self.call(methods, "import_earlier_settings"), {"ok": False, "error": "not_found"}
        )
        self.assertFalse((self.root / "own" / "settings.json").exists())
        methods, _ = self.start()
        self.assertEqual(self.call(methods, "earlier_import_marker")["rev"], 42)
        self.assertEqual(digest(self.root / "earlier"), self.before)

    def test_imports_again_keeping_this_device_s_fields_and_game_lists(self):
        methods, store = self.start()
        current = store.read()
        pins = [
            {"id": "pin:7", "appId": 7, "rank": 1, "updatedAt": 5, "deviceId": "00000000000000aa"}
        ]
        store.write({**current, "shelves": [], "devModeEnabled": True, "pinnedGames": pins})
        summary = self.call(methods, "earlier_settings")
        self.assertEqual((summary["rev"], summary["shelves"]), (42, 1))
        again = self.call(methods, "import_earlier_settings")
        self.assertTrue(again["ok"])
        self.assertEqual(len(again["state"]["shelves"]), 1)
        self.assertTrue(again["state"]["devModeEnabled"])
        self.assertEqual(again["state"]["pinnedGames"], pins)
        self.assertTrue(
            any(
                p.name.endswith("-pre-import.json")
                for p in (self.root / "own" / "backups").iterdir()
            )
        )

    def test_importing_again_changes_nothing_without_its_snapshot_until_asked_to_go_on(self):
        methods, store = self.start()
        store.write({**store.read(), "shelves": []})
        before = (self.root / "own" / "settings.json").read_bytes()
        with mock.patch.object(store, "safety_now", return_value="write_failed"):
            again = self.call(methods, "import_earlier_settings")
            self.assertEqual(again, {"ok": False, "error": "no_restore_point"})
            self.assertEqual((self.root / "own" / "settings.json").read_bytes(), before)
            again = self.call(methods, "import_earlier_settings", True)
        self.assertTrue(again["ok"])
        self.assertEqual(len(again["state"]["shelves"]), 1)


if __name__ == "__main__":
    unittest.main()
