import asyncio
import base64
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from deck_shelves_backend.host import LocalDisk
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.store import SettingsStore
from deck_shelves_backend.store.files import UserFiles, read_at_most

MIB = 1024 * 1024


def document(size: int, letter: str = "x") -> str:
    """A JSON document of `size` characters."""
    head, tail = '{"shelves": [], "pad": "', '"}'
    return head + letter * (size - len(head) - len(tail)) + tail


from .test_store import NOW, Host, put, record


class BackupsCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        # Resolved: a temporary folder behind a symbolic link would fail the path check.
        self.root = Path(self.tmp.name).resolve()
        self.home = self.root / "home"
        (self.home / "Downloads").mkdir(parents=True)
        self.host = Host(self.root)
        self.now = NOW
        self.store = SettingsStore(self.host, LocalDisk(), clock=lambda: self.now)
        self.files = UserFiles(
            self.host,
            [*self.store.all_folders(), self.host.settings_folder()],
            clock=lambda: self.now,
        )
        self.methods = SettingsMethods(self.store, None, self.files)
        self.primary = self.root / "own"
        self.backups = self.primary / "backups"

    def tearDown(self):
        self.tmp.cleanup()

    def call(self, method, *args):
        return asyncio.run(getattr(self.methods, method)(*args))

    def names(self):
        return sorted(p.name for p in self.backups.iterdir()) if self.backups.exists() else []


class Snapshots(BackupsCase):
    def test_lists_newest_first_with_time_size_and_counts_and_only_counts_quarantined_copies(self):
        put(
            self.backups / "settings-20261101-100000.json",
            record({"shelves": [{}, {}], "profiles": [{}]}, 3),
        )
        put(
            self.backups / "settings-20261102-100000-manual.json",
            json.dumps({"enabled": True, "savedFilters": [{}]}),
        )
        put(self.backups / "settings-20261103-100000-corrupt.json", "{nope")
        listing = self.call("list_backups")
        self.assertEqual(
            [b["name"] for b in listing["backups"]],
            [
                "settings-20261102-100000-manual.json",
                "settings-20261101-100000.json",
            ],
        )
        oldest = listing["backups"][-1]
        self.assertEqual(
            oldest["summary"], {"shelves": 2, "smartShelves": 0, "profiles": 1, "filters": 0}
        )
        self.assertGreater(oldest["size"], 0)
        self.assertIsInstance(oldest["mtime"], int)
        self.assertEqual(listing["quarantined"], 1)

    def test_creates_a_manual_snapshot_and_maps_each_safety_kind(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        self.call("create_backup")
        for kind in ("import", "profile", "account", "restore", "something"):
            self.call("create_safety_snapshot", kind)
        self.now += 1
        self.call("create_safety_snapshot", "profile")
        tags = [re.sub(r"-\d{3}\.json$", ".json", n.split("-", 3)[-1]) for n in self.names()]
        self.assertEqual(
            sorted(tags),
            sorted(
                [
                    "manual.json",
                    "pre-import.json",
                    "pre-profile.json",
                    "account-switch.json",
                    "pre-restore.json",
                    "pre-import.json",
                ]
            ),
        )

    def test_restore_refuses_bad_names_and_writes_through_the_normal_save_after_a_snapshot(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        put(
            self.backups / "settings-20261101-100000-manual.json",
            record({"enabled": False, "globalLogoSize": 150}, 1),
        )
        put(self.backups / "settings-20261101-100001.json", record({}, 1))
        self.assertEqual(self.call("restore_backup", "../settings.json")["error"], "invalid_name")
        self.assertEqual(self.call("restore_backup", "settings-x/y.json")["error"], "invalid_name")
        self.assertEqual(
            self.call("restore_backup", "settings-20991231-000000.json")["error"], "not_found"
        )
        self.assertEqual(
            self.call("restore_backup", "settings-20261101-100001.json")["error"], "invalid_backup"
        )
        before = self.names()
        restored = self.call("restore_backup", "settings-20261101-100000-manual.json")
        self.assertTrue(restored["ok"])
        self.assertEqual(restored["state"]["globalLogoSize"], 150)
        added = [n for n in self.names() if n not in before]
        self.assertEqual(len(added), 1)
        taken = added[0]
        self.assertTrue(taken.endswith("-pre-restore.json"))
        self.assertTrue(json.loads((self.backups / taken).read_text())["state"]["enabled"])
        self.assertEqual(json.loads((self.primary / "settings.json").read_text())["rev"], 3)

    def test_deletes_only_a_valid_name(self):
        put(self.backups / "settings-20261101-100000.json", record({"enabled": True}, 1))
        self.assertFalse(self.call("delete_backup", "../x.json")["ok"])
        answer = self.call("delete_backup", "settings-20261101-100000.json")
        self.assertTrue(answer["ok"])
        self.assertEqual(answer["backups"], [])

    def test_delete_all_keeps_the_records_and_a_write_under_way(self):
        shared = self.root / "data" / "deck-shelves" / "core"
        for folder in (self.primary, shared):
            put(folder / "settings.json", record({"enabled": True}, 1))
            put(folder / "settings.json.bak", record({"enabled": True}, 0))
            put(folder / "backups" / "settings-20261101-100000.json", record({"enabled": True}, 1))
            put(folder / "backups" / "settings-20261101-100000-corrupt.json", "{")
            put(folder / "settings.json.77.tmp", "x")
            os.utime(folder / "settings.json.77.tmp", (NOW - 60, NOW - 60))
            put(folder / "settings.json.78.tmp", "x")
            os.utime(folder / "settings.json.78.tmp", (NOW - 1, NOW - 1))
        answer = self.call("clear_backups")
        self.assertEqual(answer["removed"], 6)
        for folder in (self.primary, shared):
            self.assertTrue((folder / "settings.json").exists())
            self.assertTrue((folder / "settings.json.bak").exists())
            self.assertTrue((folder / "settings.json.78.tmp").exists())
            self.assertEqual(list((folder / "backups").iterdir()), [])


class SnapshotDisk(LocalDisk):
    """Hands every snapshot's bytes to `land`, which answers what reaches the disk or raises."""

    def __init__(self, land):
        self.land = land

    def write_new(self, path, data, private=False):
        if os.sep + "backups" + os.sep in path:
            data = self.land(data)
        super().write_new(path, data, private)


def no_room(data):
    raise OSError("no room")


class SnapshotsNotKept(BackupsCase):
    def use(self, land):
        store = SettingsStore(self.host, SnapshotDisk(land), clock=lambda: self.now)
        self.methods = SettingsMethods(store, None, self.files)

    def test_a_snapshot_that_cannot_be_written_answers_why(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        self.use(no_room)
        for answer in (
            self.call("create_backup"),
            self.call("create_safety_snapshot", "import"),
        ):
            self.assertFalse(answer["ok"])
            self.assertEqual(answer["error"], "write_failed")
            self.assertEqual(answer["backups"], [])
        self.assertIn("warning", [level for level, _ in self.host.logs])

    def test_a_snapshot_that_reads_back_differently_is_removed_and_answers_why(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        self.use(lambda data: data[:-1])
        answer = self.call("create_safety_snapshot", "import")
        self.assertEqual((answer["ok"], answer["error"]), (False, "unreadable"))
        self.assertEqual(self.names(), [])

    def test_a_restore_whose_snapshot_fails_changes_nothing_until_asked_to_go_on(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        put(self.backups / "settings-20261101-100000-manual.json", record({"enabled": False}, 1))
        self.use(no_room)
        name = "settings-20261101-100000-manual.json"
        answer = self.call("restore_backup", name)
        self.assertEqual(answer, {"ok": False, "error": "no_restore_point"})
        self.assertEqual(json.loads((self.primary / "settings.json").read_text())["rev"], 2)
        self.assertFalse(self.call("restore_backup", name, "yes")["ok"])
        # A disk with no room fails the write's own daily copy as well.
        self.assertEqual(self.call("restore_backup", name, True)["error"], "write_failed")
        self.use(lambda data: data[:-1])
        self.assertEqual(self.call("restore_backup", name)["error"], "no_restore_point")
        restored = self.call("restore_backup", name, True)
        self.assertTrue(restored["ok"])
        self.assertFalse(restored["state"]["enabled"])

    def test_with_no_record_there_is_nothing_to_keep(self):
        self.use(no_room)
        self.assertTrue(self.call("create_safety_snapshot", "import")["ok"])
        self.assertTrue(self.call("create_backup")["ok"])

    def test_a_kept_snapshot_answers_ok(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        answer = self.call("create_safety_snapshot", "import")
        self.assertTrue(answer["ok"])
        self.assertNotIn("error", answer)
        self.assertEqual(len(answer["backups"]), 1)


class Files(BackupsCase):
    def test_writes_and_reads_json_only_in_the_allowed_folders(self):
        downloads = self.home / "Downloads" / "a.json"
        self.assertTrue(self.call("write_json_file", str(downloads), '{"a": 1}'))
        self.assertEqual(
            self.call("read_json_file", str(downloads)), {"ok": True, "content": '{"a": 1}'}
        )
        self.assertTrue(self.call("write_json_file", f"file://{self.home}/Documents/b.json", "[]"))
        inside = self.home / ".local" / "share" / "deck-shelves"
        self.assertTrue(
            UserFiles(self.host, [str(inside)]).write_json(str(inside / "c.json"), "{}")
        )
        self.assertFalse(self.call("write_json_file", str(self.primary / "c.json"), "{}"))
        self.assertFalse(self.call("write_json_file", str(self.home / ".ssh" / "d.json"), "{}"))
        self.assertFalse(self.call("write_json_file", str(self.home / "Downloads" / "e.txt"), "{}"))
        self.assertFalse(
            self.call("write_json_file", str(self.home / "Downloads" / "f.json"), "not json")
        )
        (self.home / "Desktop").mkdir()
        os.symlink(self.home / "Desktop", self.home / "Downloads" / "link")
        self.assertFalse(
            self.call("write_json_file", str(self.home / "Downloads" / "link" / "g.json"), "{}")
        )
        self.assertEqual(
            self.call("read_json_file", str(self.home / "Downloads" / "none.json")), {"ok": False}
        )

    def test_refuses_a_path_no_file_can_have(self):
        for name in ("a\0.json", "\0/a.json", "\ud800.json"):
            path = str(self.home / "Downloads") + "/" + name
            self.assertFalse(self.call("write_json_file", path, "{}"))
            self.assertFalse(self.call("export_settings", path))
            self.assertEqual(self.call("read_json_file", path), {"ok": False})
            self.assertFalse(self.call("import_backup", path)["ok"])
            image = path.replace(".json", ".png")
            self.assertEqual(UserFiles(self.host, []).read_image(image), {"ok": False})

    def test_reads_writes_and_imports_files_of_up_to_16_mib(self):
        folder = self.home / "Downloads"
        fits, over = document(16 * MIB), document(16 * MIB + 1)
        self.assertTrue(self.call("write_json_file", str(folder / "fits.json"), fits))
        self.assertFalse(self.call("write_json_file", str(folder / "over.json"), over))
        wide = document(8 * MIB + 16, "é")
        self.assertFalse(self.call("write_json_file", str(folder / "wide.json"), wide))
        self.assertEqual(sorted(p.name for p in folder.iterdir()), ["fits.json"])
        put(folder / "over.json", over)
        read = self.call("read_json_file", str(folder / "fits.json"))
        self.assertEqual(read, {"ok": True, "content": fits})
        self.assertEqual(self.call("read_json_file", str(folder / "over.json")), {"ok": False})
        self.assertTrue(self.call("import_backup", str(folder / "fits.json"))["ok"])
        self.assertFalse(self.call("import_backup", str(folder / "over.json"))["ok"])
        self.assertEqual(len([n for n in self.names() if n.endswith("-import.json")]), 1)

    def test_a_file_is_never_read_through_a_link_swapped_in_after_the_check(self):
        folder = self.home / "Downloads"
        put(folder / "real.json", "{}")
        (folder / "swapped.json").symlink_to(folder / "real.json")
        with self.assertRaises(OSError):
            read_at_most(str(folder / "swapped.json"), MIB)

    def test_an_export_sweeps_only_earlier_temporaries_of_its_folder(self):
        folder = self.home / "Downloads"
        put(folder / "done.json", "{}")
        aged = {
            "done.json.tmp": 40,
            "young.json.tmp": 5,
            "old.json.tmp": 660,
            "old.json.0a1b2c3d.tmp": 660,
            "young.json.4e5f6a7b.tmp": 5,
            "notes.json.mine.tmp": 660,
        }
        for name, age in aged.items():
            put(folder / name, "x")
            os.utime(folder / name, (NOW - age, NOW - age))
        put(self.home / "Desktop" / "old.json.tmp", "x")
        os.utime(self.home / "Desktop" / "old.json.tmp", (NOW - 660, NOW - 660))
        self.assertTrue(self.call("write_json_file", str(folder / "new.json"), "{}"))
        left = sorted(p.name for p in folder.iterdir())
        self.assertEqual(
            left,
            [
                "done.json",
                "new.json",
                "notes.json.mine.tmp",
                "young.json.4e5f6a7b.tmp",
                "young.json.tmp",
            ],
        )
        self.assertTrue((self.home / "Desktop" / "old.json.tmp").exists())

    def test_an_export_writes_a_new_temporary_and_never_through_a_link(self):
        folder = self.home / "Downloads"
        outside = self.root / "outside.json"
        outside.write_text("{}")
        (folder / "new.json.00000000.tmp").symlink_to(outside)
        with mock.patch("secrets.token_hex", return_value="00000000"):
            self.assertFalse(self.call("write_json_file", str(folder / "new.json"), '{"a": 1}'))
        self.assertEqual(outside.read_text(), "{}")
        self.assertFalse((folder / "new.json").exists())
        with mock.patch("secrets.token_hex", side_effect=["11111111", "22222222"]) as drawn:
            self.assertTrue(self.call("write_json_file", str(folder / "new.json"), '{"a": 1}'))
            self.assertTrue(self.call("write_json_file", str(folder / "new.json"), '{"a": 2}'))
        self.assertEqual(drawn.call_count, 2)
        self.assertEqual(json.loads((folder / "new.json").read_text()), {"a": 2})

    def test_the_full_export_leaves_the_account_record_out(self):
        self.store.write({"enabled": True, "accountSettings": {"owner": "0123456789abcdef"}})
        target = self.home / "Downloads" / "deck-shelves.json"
        self.assertTrue(self.call("export_settings", str(target)))
        exported = json.loads(target.read_text())
        self.assertTrue(exported["state"]["enabled"])
        self.assertNotIn("accountSettings", exported["state"])
        self.assertFalse(self.call("export_settings", str(self.home / ".config" / "x.json")))

    def test_exports_a_snapshot_without_the_account_record_and_imports_a_document(self):
        data = record({"enabled": True, "accountSettings": {"owner": "0123456789abcdef"}}, 1)
        put(self.backups / "settings-20261101-100000.json", data)
        target = self.home / "Downloads" / "snap.json"
        self.assertTrue(self.call("export_backup", "settings-20261101-100000.json", str(target)))
        self.assertEqual(json.loads(target.read_text()), {"state": {"enabled": True}})
        self.assertFalse(self.call("export_backup", "settings-20991231-000000.json", str(target)))
        put(self.home / "Downloads" / "shelves.json", json.dumps({"shelves": []}))
        put(self.home / "Downloads" / "other.json", json.dumps({"look": 1}))
        self.assertTrue(
            self.call("import_backup", str(self.home / "Downloads" / "shelves.json"))["ok"]
        )
        self.assertFalse(
            self.call("import_backup", str(self.home / "Downloads" / "other.json"))["ok"]
        )
        self.assertEqual(len([n for n in self.names() if n.endswith("-import.json")]), 1)

    def test_the_default_folder_is_downloads_then_desktop_then_home(self):
        self.assertEqual(self.call("default_folder"), str(self.home / "Downloads"))
        os.rmdir(self.home / "Downloads")
        self.assertEqual(self.call("default_folder"), str(self.home))

    def test_writes_in_the_default_folder_of_a_home_behind_a_symbolic_link(self):
        real = self.root / "disk"
        self.home.rename(real)
        self.home.symlink_to(real)
        folder = self.call("default_folder")
        self.assertEqual(folder, str(real / "Downloads"))
        self.assertTrue(self.call("write_json_file", f"{folder}/a.json", "{}"))
        self.assertTrue(self.call("write_json_file", "~/Downloads/b.json", "{}"))
        self.assertTrue(self.call("export_settings", f"{folder}/c.json"))
        self.assertEqual(
            sorted(p.name for p in (real / "Downloads").iterdir())[:2], ["a.json", "b.json"]
        )


class Images(BackupsCase):
    def test_the_pictures_folder_is_pictures_then_home(self):
        self.assertEqual(self.call("pictures_folder"), str(self.home))
        (self.home / "Pictures").mkdir()
        self.assertEqual(self.call("pictures_folder"), str(self.home / "Pictures"))

    def test_the_pictures_folder_of_a_home_behind_a_symbolic_link_is_the_real_one(self):
        real = self.root / "disk"
        (self.home / "Pictures").mkdir()
        self.home.rename(real)
        self.home.symlink_to(real)
        self.assertEqual(self.call("pictures_folder"), str(real / "Pictures"))

    def test_reads_images_only_from_pictures_and_the_folders_of_the_file_dialogs(self):
        store = self.home / ".local" / "share" / "deck-shelves"
        files = UserFiles(self.host, [str(store)])
        for folder in ("Pictures", "Downloads", "Documents", ".local/share/deck-shelves"):
            put(self.home / folder / "card.png", b"\x89PNG")
            self.assertTrue(files.read_image(str(self.home / folder / "card.png"))["ok"])
        for folder in ("Videos", ".local/share/Steam/userdata", ""):
            put(self.home / folder / "card.png", b"\x89PNG")
            self.assertEqual(files.read_image(str(self.home / folder / "card.png")), {"ok": False})

    def test_reads_an_image_of_pictures_as_a_data_address(self):
        image = self.home / "Pictures" / "card.png"
        image.parent.mkdir()
        image.write_bytes(b"\x89PNG")
        self.assertEqual(
            self.call("read_image", str(image)),
            {"ok": True, "dataUrl": "data:image/png;base64,iVBORw=="},
        )

    def test_reads_no_link_no_other_type_no_large_file_and_nothing_outside_the_home(self):
        pictures = self.home / "Pictures"
        pictures.mkdir()
        (pictures / "notes.txt").write_text("text")
        (pictures / "large.jpg").write_bytes(b"0" * (8 * 1024 * 1024 + 1))
        outside = self.root / "outside.png"
        outside.write_bytes(b"\x89PNG")
        (pictures / "link.png").symlink_to(outside)
        for name in ("notes.txt", "large.jpg", "link.png", "missing.png"):
            self.assertEqual(self.call("read_image", str(pictures / name)), {"ok": False})
        self.assertEqual(self.call("read_image", str(outside)), {"ok": False})
        self.assertEqual(self.call("read_image", 5), {"ok": False})


PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 16
PNG_TEXT = base64.b64encode(PNG).decode("ascii")
NAME = "Deck Shelves Rewind 2027 - Summary.png"


class Pictures(BackupsCase):
    def test_answers_without_writing_when_asked_with_nothing(self):
        self.assertEqual(self.call("save_picture"), {"ok": False})
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ["Downloads"])

    def test_saves_in_pictures_beside_a_file_of_the_same_name(self):
        pictures = self.home / "Pictures"
        pictures.mkdir()
        self.assertEqual(self.call("save_picture", NAME, PNG_TEXT), {"ok": True, "name": NAME})
        again = self.call("save_picture", NAME, PNG_TEXT)
        self.assertEqual(again, {"ok": True, "name": "Deck Shelves Rewind 2027 - Summary (2).png"})
        self.assertEqual((pictures / NAME).read_bytes(), PNG)
        self.assertEqual(len(list(pictures.iterdir())), 2)

    def test_saves_in_the_home_without_pictures(self):
        self.assertTrue(self.call("save_picture", NAME, PNG_TEXT)["ok"])
        self.assertEqual((self.home / NAME).read_bytes(), PNG)

    def test_leaves_nothing_behind_when_the_move_fails(self):
        pictures = self.home / "Pictures"
        pictures.mkdir()
        with mock.patch("os.replace", side_effect=OSError):
            self.assertEqual(self.call("save_picture", NAME, PNG_TEXT), {"ok": False})
        self.assertEqual(list(pictures.iterdir()), [])

    def test_refuses_another_name_another_type_or_a_large_file(self):
        large = base64.b64encode(PNG + b"0" * (8 * 1024 * 1024)).decode("ascii")
        refused = [
            ("../outside.png", PNG_TEXT),
            (".hidden.png", PNG_TEXT),
            ("card.jpg", PNG_TEXT),
            (NAME, base64.b64encode(b"GIF89a").decode("ascii")),
            (NAME, "not base64!"),
            (NAME, large),
            (5, PNG_TEXT),
        ]
        for name, data in refused:
            self.assertEqual(self.call("save_picture", name, data), {"ok": False}, name)
        self.assertEqual(sorted(p.name for p in self.home.iterdir()), ["Downloads"])


if __name__ == "__main__":
    unittest.main()
