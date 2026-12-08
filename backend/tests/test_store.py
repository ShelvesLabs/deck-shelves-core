import asyncio
import hashlib
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from deck_shelves_backend.host import LocalDisk
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.sanitizer import sanitize
from deck_shelves_backend.store import SettingsStore, parse_record, settings_store
from deck_shelves_backend.store.records import MAX_SIZE, Origin, Record, record_bytes

NOW = 1_792_076_400.0


class Host:
    def __init__(self, root: Path, own: str = "own", earlier=(), shared=True, pid=4242):
        self.root = root
        self.own = str(root / own)
        self.earlier = [str(root / name) for name in earlier]
        self.shared = shared
        self.process = pid
        self.logs: list[tuple[str, str]] = []

    def settings_folder(self):
        return self.own

    def earlier_folders(self):
        return self.earlier

    def shared_folder_allowed(self):
        return self.shared

    def environment(self):
        return {"DECK_SHELVES_SETTINGS_DIR": str(self.root / "data" / "deck-shelves")}

    def platform(self):
        return "linux"

    def home(self):
        return str(self.root / "home")

    def pid(self):
        return self.process

    def log(self, level, message):
        self.logs.append((level, message))


class FailingDisk(LocalDisk):
    def __init__(self, fails):
        self.fails = fails

    def replace(self, source, target):
        if self.fails(target):
            raise OSError("no room")
        super().replace(source, target)


def record(state: dict, rev: int | None = None, updated_at: int = 1) -> bytes:
    if rev is None:
        return json.dumps(state).encode()
    return json.dumps({"state": state, "rev": rev, "updatedAt": updated_at}).encode()


def put(path: Path, data: bytes | str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data if isinstance(data, bytes) else data.encode())


def stored(path: Path):
    return parse_record(path.read_bytes())


class StoreCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def store(self, host=None, disk=None, **options) -> SettingsStore:
        self.host = host or Host(self.root)
        return SettingsStore(self.host, disk or LocalDisk(), clock=lambda: NOW, **options)

    @property
    def primary(self) -> Path:
        return self.root / "own"

    @property
    def shared(self) -> Path:
        return self.root / "data" / "deck-shelves" / "core"


class Records(StoreCase):
    def test_reads_records_flat_documents_and_states_that_are_not_objects(self):
        self.assertEqual(parse_record(record({"enabled": True}, 4)).rev, 4)
        self.assertEqual(parse_record(json.dumps({"state": {}}).encode()).rev, 0)
        flat = parse_record(record({"enabled": True}))
        self.assertEqual((flat.rev, flat.updated_at, flat.state), (0, 0, {"enabled": True}))
        self.assertIsNone(parse_record(json.dumps({"state": [1]}).encode()))

    def test_writes_the_next_revision_off_the_event_loop(self):
        put(self.primary / "settings.json", record({"enabled": True}, 4))
        seen = []

        class Watching(LocalDisk):
            def write_new(self, path, data):
                try:
                    asyncio.get_running_loop()
                    seen.append("loop")
                except RuntimeError:
                    seen.append("thread")
                super().write_new(path, data)

        store = self.store(disk=Watching())
        written = asyncio.run(SettingsMethods(store).set_settings({"enabled": False}))
        self.assertTrue(written)
        self.assertEqual(set(seen), {"thread"})
        current = stored(self.primary / "settings.json")
        self.assertEqual((current.rev, current.updated_at), (5, int(NOW * 1000)))
        self.assertEqual(stored(self.primary / "settings.json.bak").rev, 4)

    def test_a_failed_rename_leaves_everything_as_it_was(self):
        put(self.primary / "settings.json", record({"enabled": True}, 4))
        put(self.primary / "settings.json.bak", record({"enabled": True}, 3))
        store = self.store(
            disk=FailingDisk(lambda target: target.endswith(os.sep + "settings.json"))
        )
        before = {p.name: p.read_bytes() for p in self.primary.iterdir() if p.is_file()}
        self.assertFalse(store.write({"enabled": False}))
        after = {p.name: p.read_bytes() for p in self.primary.iterdir() if p.is_file()}
        self.assertEqual(after["settings.json"], before["settings.json"])
        self.assertFalse([name for name in after if name.endswith(".tmp")])

    def test_an_unreadable_record_is_quarantined_before_the_write(self):
        put(self.primary / "settings.json", "not json")
        put(self.primary / "settings.json.bak", record({"enabled": True}, 7))
        self.assertTrue(self.store().write({"enabled": False}))
        quarantined = list((self.primary / "backups").glob("*-corrupt.json"))
        self.assertEqual([p.read_bytes() for p in quarantined], [b"not json"])
        self.assertEqual(stored(self.primary / "settings.json.bak").rev, 7)
        self.assertEqual(stored(self.primary / "settings.json").rev, 8)

    def test_a_save_that_changes_nothing_writes_nothing(self):
        state = sanitize({"enabled": True, "hideRecents": True})
        put(self.primary / "settings.json", record(dict(reversed(state.items())), 4))
        self.assertTrue(self.store().write({"hideRecents": True, "enabled": True}))
        self.assertEqual(stored(self.primary / "settings.json").rev, 4)
        self.assertFalse((self.primary / "settings.json.bak").exists())
        self.assertFalse((self.primary / "backups").exists())

    def test_refuses_a_record_over_16_mib_before_writing_anything(self):
        self.assertEqual(MAX_SIZE, 16 * 1024 * 1024)
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        put(self.primary / "settings.json.bak", record({"enabled": True}, 1))
        put(self.shared / "settings.json", record({"enabled": True}, 2))
        store = self.store()
        document = {"enabled": False, "hideRecents": True}
        size = len(record_bytes(Record(sanitize(document), 3, int(NOW * 1000))))
        folders = [self.primary, self.shared]

        def contents():
            return {p: p.read_bytes() for f in folders for p in f.rglob("*") if p.is_file()}

        before = contents()
        with mock.patch.object(settings_store, "MAX_SIZE", size - 1):
            self.assertFalse(store.write(document))
        self.assertEqual(contents(), before)
        self.assertIn(("error", "settings: refused a document over 16 MiB"), self.host.logs)
        with mock.patch.object(settings_store, "MAX_SIZE", size):
            self.assertTrue(store.write(document))
        self.assertEqual(stored(self.primary / "settings.json").rev, 3)

    def test_never_writes_through_a_link_at_its_temporary_name(self):
        put(self.primary / "settings.json", record({"enabled": True}, 1))
        outside = self.root / "outside.txt"
        outside.write_text("mine")
        temporary = self.primary / "settings.json.4242.tmp"
        temporary.symlink_to(outside)
        store = self.store()
        self.assertFalse(store.write({"enabled": False}))
        self.assertEqual(outside.read_text(), "mine")
        self.assertFalse(os.path.lexists(temporary))
        self.assertTrue(store.write({"enabled": False}))
        self.assertEqual(stored(self.primary / "settings.json").rev, 2)

    def test_refuses_a_save_its_own_store_has_already_overtaken(self):
        store = self.store()
        late = {"session": "a", "order": 4}
        self.assertTrue(store.write({"enabled": True}, origin={"session": "a", "order": 5}))
        self.assertFalse(asyncio.run(SettingsMethods(store).set_settings({}, origin=late)))
        self.assertTrue(stored(self.primary / "settings.json").state["enabled"])
        self.assertIn(("warning", "settings: refused a save older than the record"), self.host.logs)
        self.assertTrue(store.write({"hideRecents": True}, origin={"session": "a", "order": 6}))
        self.assertTrue(store.write({"hideRecents": True}, origin={"session": "a", "order": 6}))
        self.assertTrue(store.write({"hideRecents": False}, origin={"session": "b", "order": 1}))
        self.assertTrue(store.write({"hideRecents": True}))
        current = stored(self.primary / "settings.json")
        self.assertEqual((current.rev, current.origin), (4, Origin("b", 1)))
        self.assertEqual(stored(self.shared / "settings.json").origin, Origin("b", 1))

    def test_mirrors_into_the_shared_folder_by_revision(self):
        put(self.primary / "settings.json", record({"enabled": True}, 2))
        put(self.shared / "settings.json", record({"enabled": True}, 2))
        self.store().write({"enabled": False})
        self.assertEqual(stored(self.shared / "settings.json").rev, 3)
        (self.shared / "settings.json").unlink()
        self.store().write({"enabled": True})
        self.assertEqual(stored(self.shared / "settings.json").rev, 4)
        apart = self.root / "apart"
        absent = self.store(host=Host(apart, shared=False))
        absent.write({"enabled": True})
        self.assertFalse((apart / "data").exists())
        failing = self.store(disk=FailingDisk(lambda target: "core" in target))
        self.assertTrue(failing.write({"enabled": False}))
        self.assertTrue(any(level == "warning" for level, _ in self.host.logs))
        self.assertFalse(list(self.shared.glob("*.tmp")))

    def test_reconciles_by_revision_before_a_read(self):
        put(self.primary / "settings.json", record({"enabled": False}, 3))
        put(self.shared / "settings.json", record({"enabled": True, "hideRecents": True}, 5))
        store = self.store()
        self.assertTrue(store.read()["hideRecents"])
        self.assertEqual(stored(self.primary / "settings.json").rev, 5)
        modified = (self.primary / "settings.json").stat().st_mtime_ns
        store.read()
        self.assertEqual((self.primary / "settings.json").stat().st_mtime_ns, modified)
        put(self.shared / "settings.json", "broken")
        store.read()
        self.assertEqual(stored(self.shared / "settings.json").rev, 5)
        self.assertEqual(len(list((self.shared / "backups").glob("*-corrupt.json"))), 1)
        self.assertTrue(store.was_recovered())

    def test_reads_the_defaults_a_copy_or_the_record(self):
        store = self.store()
        self.assertEqual(store.read(), sanitize({}))
        put(self.primary / "settings.json", "broken")
        put(self.primary / "settings.json.bak", record({"enabled": True}, 6))
        self.assertTrue(store.read()["enabled"])
        self.assertTrue(store.was_recovered())
        self.assertEqual(len(list((self.primary / "backups").glob("*-corrupt.json"))), 1)
        (self.primary / "settings.json.bak").unlink()
        put(
            self.primary / "backups" / "settings-20261010-120000.json",
            record({"hideRecents": True}, 2),
        )
        put(self.primary / "backups" / "settings-20261011-120000.json", record({}, 3))
        self.assertTrue(store.read()["hideRecents"])
        put(self.primary / "settings.json", record({"enabled": False, "shelves": []}, 9))
        self.assertEqual(store.read(), sanitize({"enabled": False}))

    def test_the_recovery_notice_is_cleared_when_read(self):
        put(self.primary / "settings.json", "broken")
        store = self.store()
        store.read()
        self.assertEqual([store.was_recovered(), store.was_recovered()], [True, False])

    def test_the_first_start_runs_the_import_and_writes_one_record(self):
        steps = []
        store = self.store(import_step=lambda: steps.append("import"))
        store.start()
        self.assertEqual(steps, ["import"])
        self.assertEqual(stored(self.primary / "settings.json").rev, 1)
        store.start()
        self.assertEqual(steps, ["import"])

    def test_a_save_carries_the_safety_snapshot_it_names(self):
        put(self.primary / "settings.json", record({"enabled": True}, 4))
        store = self.store()
        store.write({"enabled": False}, "profile")
        snapshots = sorted(p.name for p in (self.primary / "backups").iterdir())
        self.assertEqual(len(snapshots), 2)
        pre_profile = [n for n in snapshots if n.endswith("-pre-profile.json")]
        data = (self.primary / "backups" / pre_profile[0]).read_bytes()
        self.assertEqual(parse_record(data).rev, 4)
        store.write({"enabled": True})
        self.assertEqual(len(list((self.primary / "backups").iterdir())), 2)
        store.write({"enabled": True}, "profile")
        self.assertEqual(len(list((self.primary / "backups").iterdir())), 2)


class Folders(StoreCase):
    def digest(self, folder: Path) -> dict[str, str]:
        files = (p for p in folder.rglob("*") if p.is_file() and "core" not in p.parts)
        return {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files}

    def test_files_of_the_earlier_line_are_never_touched(self):
        canonical = self.root / "data" / "deck-shelves"
        place = self.root / "place"
        put(canonical / "settings.json", record({"enabled": True}, 40))
        put(canonical / "settings.json.9999.tmp", "{")
        put(place / "settings.json", record({"enabled": True}, 42))
        put(place / "backups" / "settings-20261010-120000.json", record({}, 1))
        old = NOW - 3600
        os.utime(canonical / "settings.json.9999.tmp", (old, old))
        before = {**self.digest(canonical), **self.digest(place)}
        store = self.store(host=Host(self.root, own="place", earlier=("place",)))
        store.start()
        store.write({"enabled": False})
        store.read()
        store.unload()
        self.assertEqual({**self.digest(canonical), **self.digest(place)}, before)
        self.assertTrue((place / "core" / "settings.json").exists())
        self.assertTrue((canonical / "core" / "settings.json").exists())

    def test_unloading_mirrors_the_record_once_more(self):
        put(self.primary / "settings.json", record({"enabled": True}, 7))
        put(self.shared / "settings.json", record({"enabled": False}, 6))
        self.store().unload()
        self.assertEqual(stored(self.shared / "settings.json").rev, 7)

    def test_two_editions_meet_only_in_the_shared_folder(self):
        first = self.store(host=Host(self.root, own="first-edition"))
        second = self.store(host=Host(self.root, own="second-edition"))
        first.write({"enabled": True})
        second.write({"enabled": True, "hideRecents": True})
        self.assertEqual(stored(self.shared / "settings.json").rev, 1)
        self.assertTrue(first.read()["enabled"])
        second.write({"enabled": True, "hideRecents": True, "hideHomeTabs": True})
        self.assertTrue(first.read()["hideHomeTabs"])
        self.assertEqual(stored(self.root / "first-edition" / "settings.json").rev, 2)
        names = {p.name for p in self.root.iterdir()}
        self.assertEqual(names, {"first-edition", "second-edition", "data"})


class Leftovers(StoreCase):
    def test_the_sweep_takes_only_old_leftovers_of_other_processes(self):
        put(self.primary / "settings.json", record({"enabled": True}, 1))
        for name, age in (
            ("settings.json.1.tmp", 660),
            ("settings.json.2.tmp", 300),
            ("settings.json.4242.tmp", 1200),
        ):
            put(self.primary / name, "{")
            os.utime(self.primary / name, (time.time() - age, time.time() - age))
        SettingsStore(Host(self.root), LocalDisk()).start()
        left = sorted(p.name for p in self.primary.glob("*.tmp"))
        self.assertEqual(left, ["settings.json.2.tmp", "settings.json.4242.tmp"])


if __name__ == "__main__":
    unittest.main()
