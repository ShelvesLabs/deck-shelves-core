import asyncio
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from deck_shelves_backend.data import data_place, place
from deck_shelves_backend.host import LocalDisk
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.store import SettingsStore
from deck_shelves_backend.store.files import UserFiles

from .test_store import NOW, Host, put, record

# The backend job runs without the npm package beside this one; `pnpm check` runs these with it.
try:
    from shelveslabs_data import Dataset

    from deck_shelves_backend.data.datasets import DATASETS
    from deck_shelves_backend.data.keeper import DataKeeper
except ImportError:
    DataKeeper = None

needs_library = unittest.skipIf(DataKeeper is None, "needs the data library's backend package")

DAY = 86_400
ACCOUNT = "0123456789abcdef"


class DataHost(Host):
    def __init__(self, root: Path, data: str | None = "data-folder", installation=None):
        super().__init__(root)
        self.data = str(root / data) if data else None
        self.installation = installation

    def data_folder(self):
        return self.data

    def installation_folder(self):
        return self.installation


class Place(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()

    def tearDown(self):
        self.tmp.cleanup()

    @needs_library
    def test_a_data_folder_outside_the_installation_keeps_the_data(self):
        found = data_place(DataHost(self.root))
        self.assertEqual((found.folder, found.reason), (str(self.root / "data-folder"), ""))

    @needs_library
    def test_no_folder_and_a_folder_inside_the_installation_keep_nothing(self):
        self.assertEqual(data_place(Host(self.root)).reason, "no-folder")
        self.assertEqual(data_place(DataHost(self.root, None)).reason, "no-folder")
        inside = DataHost(self.root, "plugin/data", str(self.root / "plugin"))
        self.assertEqual(data_place(inside), place.DataPlace(None, "inside-installation"))

    @needs_library
    def test_without_the_package_or_at_another_protocol_nothing_is_kept(self):
        with mock.patch.object(place, "shelveslabs_data", None):
            self.assertEqual(data_place(DataHost(self.root)).reason, "missing")
        with mock.patch.object(place.shelveslabs_data, "PROTOCOL", 2):
            self.assertEqual(data_place(DataHost(self.root)).reason, "protocol")


@needs_library
class DataCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.home = self.root / "home"
        (self.home / "Downloads").mkdir(parents=True)
        self.now = NOW
        self.host = DataHost(self.root)
        self.store = SettingsStore(self.host, LocalDisk(), clock=lambda: self.now)
        self.files = UserFiles(self.host, self.store.all_folders(), clock=lambda: self.now)
        self.methods = SettingsMethods(self.store, None, self.files, data=data_place(self.host))
        self.primary = self.root / "own"
        self.backups = self.primary / "backups"
        put(
            self.primary / "settings.json",
            record({"enabled": True, "shelves": [{}], "globalLogoSize": 140}, 2),
        )

    def tearDown(self):
        self.tmp.cleanup()

    def call(self, method, *args, **named):
        return asyncio.run(getattr(self.methods, method)(*args, **named))

    def names(self):
        return [entry["name"] for entry in self.call("list_backups")["backups"]]

    def later(self, seconds=1):
        self.now += seconds


class Points(DataCase):
    def test_takes_points_through_the_library_with_their_kind_and_counts(self):
        self.assertTrue(self.call("create_backup")["ok"])
        for kind in ("import", "profile", "account", "restore", "reset", "something"):
            self.later()
            self.assertTrue(self.call("create_safety_snapshot", kind)["ok"])
        kinds = [name.split("-", 3)[-1].rsplit("-", 1)[0] for name in self.names()]
        # Six automatic ones: the oldest went.
        expected = ["pre-import", "pre-reset", "pre-restore", "account-switch", "pre-profile"]
        self.assertEqual(kinds, [*expected, "manual"])
        newest = self.call("list_backups")["backups"][-1]
        self.assertEqual(newest["summary"]["shelves"], 1)
        self.assertEqual(newest["mtime"], int(NOW))
        self.assertFalse(self.backups.exists())

    def test_a_second_pre_profile_point_within_a_minute_is_not_taken(self):
        self.call("create_safety_snapshot", "profile")
        self.later(30)
        self.call("create_safety_snapshot", "profile")
        self.later(31)
        self.call("create_safety_snapshot", "profile")
        self.assertEqual(len(self.names()), 2)

    def test_a_write_takes_a_daily_point_once_a_day(self):
        self.store.write({"enabled": False})
        self.later(DAY - 60)
        self.store.write({"enabled": True})
        self.later(120)
        self.store.write({"enabled": False})
        daily = [name for name in self.names() if name.count("-") == 3]
        self.assertEqual(len(daily), 2)

    def test_keeps_five_automatic_points_and_every_manual_one(self):
        for _ in range(3):
            self.later()
            self.call("create_backup")
        for _ in range(8):
            self.later()
            self.call("create_safety_snapshot", "import")
        names = self.names()
        self.assertEqual(sum("-manual-" in name for name in names), 3)
        self.assertEqual(sum("-pre-import-" in name for name in names), 5)

    def test_restores_a_point_through_the_normal_write_after_a_pre_restore_one(self):
        self.call("create_backup")
        self.store.write({"enabled": False, "globalLogoSize": 150})
        manual = next(name for name in self.names() if "-manual-" in name)
        self.later()
        restored = self.call("restore_backup", manual)
        self.assertTrue(restored["ok"])
        self.assertTrue(restored["state"]["enabled"])
        self.assertTrue(any("-pre-restore-" in name for name in self.names()))
        self.assertEqual(json.loads((self.primary / "settings.json").read_text())["rev"], 4)

    def games(self, apps):
        """Writes the account's game names, a history document, and answers what is stored."""
        key = f"ds.games:{ACCOUNT}"
        value = {"version": 1, "revision": 1, "updatedAt": NOW, "value": {"apps": apps}}
        self.call("data_call", "data_commit", {"changes": [{"key": key, "value": value}]})
        return key

    def stored_games(self, key):
        return self.call("data_call", "data_read", {"key": key}).get("value", {}).get("value")

    def test_restores_the_history_a_point_holds_only_when_asked(self):
        kept = {"10": {"name": "Kept", "steam": True, "day": "2026-12-01"}}
        key = self.games(kept)
        self.call("create_backup")
        point = self.names()[0]
        later = {"20": {"name": "Later", "steam": True, "day": "2026-12-02"}}
        self.games(later)
        self.later()
        self.assertTrue(self.call("restore_backup", point)["ok"])
        self.assertEqual(self.stored_games(key), {"apps": later})
        self.later()
        restored = self.call("restore_backup", point, False, True)
        self.assertTrue(restored["ok"])
        self.assertEqual(self.stored_games(key), {"apps": kept})
        self.assertEqual(restored["state"]["globalLogoSize"], 140)

    def test_a_history_restore_that_fails_leaves_the_settings_as_they_were(self):
        self.call("create_backup")
        point = self.names()[0]
        self.store.write({"enabled": False, "globalLogoSize": 150})
        with mock.patch.object(DataKeeper, "restore_history", return_value="invalid_backup"):
            failed = self.call("restore_backup", point, False, True)
        self.assertEqual(failed, {"ok": False, "error": "invalid_backup"})
        self.assertEqual(self.store.read()["globalLogoSize"], 150)

    def test_lists_each_point_with_the_bytes_it_takes_on_disk(self):
        self.call("create_backup")
        listing = self.call("list_backups")
        [entry] = listing["backups"]
        keeper = self.methods._full._keeper
        info = keeper.call("data_snapshots")["snapshots"][0]
        stored = keeper.call("data_measure")["sizes"][f"_snapshot:{info['id']}"]
        self.assertTrue(entry["history"])
        self.assertEqual((entry["size"], listing["size"]), (stored, stored))
        self.assertLess(stored, info["size"])

    def test_sizes_count_each_point_once(self):
        self.call("create_backup")
        keeper = self.methods._full._keeper
        held = sum(n for key, n in keeper.call("data_measure")["sizes"].items() if key[0] == "_")
        self.assertEqual(self.call("data_sizes")["snapshots"], held)

    def test_restore_answers_for_names_it_cannot_restore(self):
        missing = "snapshot-20261101-100000-manual-0123456789abcdef"
        self.assertEqual(self.call("restore_backup", missing)["error"], "not_found")
        self.assertEqual(self.call("restore_backup", "../settings.json")["error"], "invalid_name")

    def test_lists_and_restores_the_snapshots_of_the_earlier_form_beside_the_points(self):
        put(
            self.backups / "settings-20261101-100000-import.json",
            record({"enabled": True, "globalLogoSize": 120}, 1),
        )
        self.call("create_backup")
        self.assertEqual(len(self.names()), 2)
        restored = self.call("restore_backup", "settings-20261101-100000-import.json")
        self.assertEqual(restored["state"]["globalLogoSize"], 120)

    def test_deletes_one_point_and_every_one(self):
        self.call("create_backup")
        put(self.backups / "settings-20261101-100000-import.json", record({"enabled": True}, 1))
        point = next(name for name in self.names() if name.startswith("snapshot-"))
        self.assertTrue(self.call("delete_backup", point)["ok"])
        self.call("create_backup")
        cleared = self.call("clear_backups")
        self.assertEqual((cleared["removed"], cleared["backups"]), (2, []))

    def test_exports_a_point_as_its_document_without_the_account_record(self):
        put(
            self.primary / "settings.json",
            record({"enabled": True, "accountSettings": {"mode": "shared"}}, 2),
        )
        self.call("create_backup")
        target = self.home / "Downloads" / "point.json"
        self.assertTrue(self.call("export_backup", self.names()[0], str(target)))
        state = json.loads(target.read_text())["state"]
        self.assertEqual(state, {"enabled": True})

    def test_an_unreadable_record_comes_back_from_the_newest_point(self):
        self.call("create_backup")
        put(self.primary / "settings.json", "{broken")
        self.assertEqual(self.store.read()["globalLogoSize"], 140)
        self.assertTrue(self.call("data_recovery")["settings"])


class FullBackup(DataCase):
    def path(self, name="deck-shelves-2026-12-11.slvault"):
        return str(self.home / "Downloads" / name)

    def test_writes_a_verified_archive_of_one_account_without_the_others(self):
        put(
            self.primary / "settings.json",
            record({"enabled": True, "accountSettings": {"mode": "shared"}}, 2),
        )
        written = self.call("export_full_backup", self.path(), "account", ACCOUNT)
        self.assertTrue(written["ok"])
        with zipfile.ZipFile(self.path()) as archive:
            self.assertEqual(archive.namelist()[0], "manifest.json")
            rows = json.loads(archive.read("documents/ds.settings.json"))
        state = rows[0]["value"]["state"]
        self.assertTrue(state["enabled"])
        self.assertNotIn("accountSettings", state)

    def test_every_account_carries_the_record_itself(self):
        self.call("export_full_backup", self.path(), "all")
        preview = self.call("inspect_full_backup", self.path())
        self.assertEqual(preview["scope"], "all")
        self.assertEqual(preview["settings"]["shelves"], [{}])
        self.assertEqual(preview["complete"], True)

    def test_refuses_paths_outside_the_user_folders_and_other_extensions(self):
        outside = str(self.root / "elsewhere.slvault")
        self.assertEqual(self.call("export_full_backup", outside)["error"], "invalid_path")
        named = self.path("backup.json")
        self.assertEqual(self.call("export_full_backup", named)["error"], "invalid_path")

    def test_writes_in_the_default_folder_of_a_home_behind_a_symbolic_link(self):
        real = self.root / "disk"
        self.home.rename(real)
        self.home.symlink_to(real)
        started = SettingsMethods(self.store, None, self.files, data=data_place(self.host))
        target = asyncio.run(started.default_folder()) + "/a.slvault"
        written = asyncio.run(started.export_full_backup(target, "account", ACCOUNT))
        self.assertTrue(written["ok"])
        self.assertTrue(zipfile.is_zipfile(real / "Downloads" / "a.slvault"))

    def test_an_import_takes_its_restore_point_and_answers_the_settings(self):
        self.call("export_full_backup", self.path(), "account", ACCOUNT)
        imported = self.call("import_full_backup", self.path())
        self.assertTrue(imported["ok"])
        self.assertEqual(imported["state"]["globalLogoSize"], 140)
        self.assertTrue(any("-pre-import-" in name for name in self.names()))

    def test_an_import_without_its_restore_point_stops_until_asked_to_go_on(self):
        self.call("export_full_backup", self.path(), "account", ACCOUNT)
        with mock.patch.object(DataKeeper, "take", return_value={"error": "write_failed"}):
            stopped = self.call("import_full_backup", self.path())
            self.assertEqual(stopped["error"], "no_restore_point")
            self.assertTrue(self.call("import_full_backup", self.path(), unprotected=True)["ok"])

    def test_a_damaged_file_is_refused_with_the_library_code(self):
        put(Path(self.path()), b"PK\x03\x04 not a zip")
        self.assertFalse(self.call("inspect_full_backup", self.path())["ok"])

    def test_sizes_count_the_records_and_the_points(self):
        self.call("create_backup")
        sizes = self.call("data_sizes")
        self.assertGreater(sizes["settings"], 0)
        self.assertGreater(sizes["snapshots"], 0)

    def test_erase_removes_the_records_the_points_and_the_library_files(self):
        self.call("create_backup")
        put(self.backups / "settings-20261101-100000-import.json", record({"enabled": True}, 1))
        self.assertTrue(self.call("erase_all_data")["ok"])
        self.assertFalse((self.primary / "settings.json").exists())
        self.assertEqual(self.names(), [])
        self.assertEqual(self.call("data_sizes")["datasets"], {})

    def test_reports_why_the_library_is_off(self):
        self.assertEqual(self.call("data_status"), {"on": True, "reason": ""})
        off = SettingsMethods(self.store, None, self.files)
        self.assertEqual(asyncio.run(off.data_status()), {"on": False, "reason": "no-folder"})
        refused = asyncio.run(off.export_full_backup(self.path()))
        self.assertEqual(refused["error"], "unavailable")
        self.assertEqual(self.call("data_protocol")["protocol"], 1)


REFUSALS = [
    ("exists", "file_exists"),
    ("link", "file_is_link"),
    ("not-a-file", "not_a_file"),
    ("outside", "invalid_path"),
]


class RefusedPath(DataCase):
    """A library that refuses the path of one call, as it does for a name that is taken, a link or
    something that is not a file."""

    def path(self):
        return str(self.home / "Downloads" / "deck-shelves-2026-12-11.slvault")

    def refusing(self, refused, reason):
        call = DataKeeper.call

        def answer(keeper, method, **named):
            if method != refused:
                return call(keeper, method, **named)
            return {"ok": False, "code": "bad-path", "params": {"path": "x", "reason": reason}}

        return mock.patch.object(DataKeeper, "call", answer)

    def test_an_export_the_library_refuses_for_its_path_says_why(self):
        for reason, error in REFUSALS:
            with self.refusing("data_export", reason):
                refused = self.call("export_full_backup", self.path(), "account", ACCOUNT)
            self.assertEqual(refused, {"ok": False, "error": error})

    def test_a_backup_the_library_refuses_to_read_for_its_path_says_why(self):
        self.call("export_full_backup", self.path(), "account", ACCOUNT)
        for reason, error in REFUSALS:
            with self.refusing("data_backup_read", reason):
                inspected = self.call("inspect_full_backup", self.path())
                imported = self.call("import_full_backup", self.path())
            self.assertEqual(inspected, {"ok": False, "error": error})
            self.assertEqual(imported, {"ok": False, "error": error})

    def test_any_other_refusal_reads_as_before(self):
        other = {"ok": False, "code": "corrupt"}
        with mock.patch.object(DataKeeper, "call", lambda *_, **__: other):
            self.assertEqual(self.call("inspect_full_backup", self.path())["error"], "corrupt")
            written = self.call("export_full_backup", self.path(), "account", ACCOUNT)
        self.assertEqual(written, {"ok": False, "error": "write_failed"})


@needs_library
class Incomplete(unittest.TestCase):
    def test_a_dataset_that_does_not_read_fails_the_backup_unless_it_may_be_partial(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            extra = Dataset("ds.extra", 1, "device", "essential", validate=lambda v: v == 1)
            keeper = DataKeeper(str(root / "data"), lambda: NOW, [str(root)], [*DATASETS, extra])
            keeper.call("data_write", key="ds.extra", value={"broken": True})
            settings = {"state": {}}
            refused = keeper.export(str(root), "x.slvault", settings, None)
            missing = {"ok": False, "error": "backup_incomplete", "missing": ["ds.extra"]}
            self.assertEqual(refused, missing)
            self.assertTrue(keeper.export(str(root), "x.slvault", settings, None, True)["ok"])


if __name__ == "__main__":
    unittest.main()
