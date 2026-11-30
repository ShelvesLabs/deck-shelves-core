import asyncio
import json
import os
import stat
import tempfile
import unittest
from pathlib import Path

from deck_shelves_backend.host import LocalDisk
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.store.account_salt import FILE, AccountSalt
from deck_shelves_backend.store.folders import Folders

SALT_A = "0123456789abcdef0123456789abcdef"
SALT_B = "fedcba9876543210fedcba9876543210"


class Host:
    def pid(self):
        return 7

    def log(self, level, message):
        pass


class RecordingDisk(LocalDisk):
    def __init__(self):
        self.replaced: list[tuple[str, str]] = []

    def replace(self, source, target):
        self.replaced.append((source, target))
        super().replace(source, target)


class FailingDisk(LocalDisk):
    def replace(self, source, target):
        raise OSError("read-only")


class AccountSaltTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.primary = self.root / "own"
        self.shared = self.root / "shared"
        self.disk = RecordingDisk()
        self.salt = AccountSalt(Host(), self.disk, Folders(str(self.primary), str(self.shared)))

    def keep(self, folder: Path, value):
        folder.mkdir(parents=True, exist_ok=True)
        (folder / FILE).write_text(json.dumps({"salt": value}))

    def read(self, folder: Path):
        return json.loads((folder / FILE).read_text())["salt"]

    def test_keeps_the_offered_salt_when_no_folder_has_one(self):
        self.assertEqual(self.salt.offer(SALT_A), SALT_A)
        self.assertEqual(self.read(self.primary), SALT_A)
        self.assertEqual(self.read(self.shared), SALT_A)
        self.assertTrue(all(source.endswith(".tmp") for source, _ in self.disk.replaced))
        mode = stat.S_IMODE(os.stat(self.primary / FILE).st_mode)
        self.assertEqual(mode & 0o077, 0)

    def test_answers_the_existing_salt_and_copies_it(self):
        self.keep(self.shared, SALT_B)
        self.assertEqual(self.salt.offer(SALT_A), SALT_B)
        self.assertEqual(self.read(self.primary), SALT_B)

    def test_prefers_the_primary_and_replaces_neither(self):
        self.keep(self.primary, SALT_A)
        self.keep(self.shared, SALT_B)
        self.assertEqual(self.salt.offer(None), SALT_A)
        self.assertEqual(self.read(self.shared), SALT_B)
        self.assertEqual(self.disk.replaced, [])

    def test_counts_an_invalid_salt_as_missing(self):
        self.keep(self.primary, "NOT-A-SALT")
        self.assertIsNone(self.salt.offer("short"))
        self.assertEqual(self.salt.offer(SALT_A), SALT_A)
        self.assertEqual(self.read(self.primary), SALT_A)

    def test_answers_no_salt_when_no_folder_could_keep_it(self):
        salt = AccountSalt(Host(), FailingDisk(), Folders(str(self.primary), None))
        self.assertIsNone(salt.offer(SALT_A))
        self.assertFalse((self.primary / FILE).exists())

    def test_a_kept_salt_is_answered_even_when_the_copy_fails(self):
        self.keep(self.primary, SALT_B)
        salt = AccountSalt(Host(), FailingDisk(), Folders(str(self.primary), str(self.shared)))
        self.assertEqual(salt.offer(SALT_A), SALT_B)

    def test_the_method_answers_the_salt_or_an_empty_one(self):
        methods = SettingsMethods(None, self.salt)
        self.assertEqual(asyncio.run(methods.keep_account_salt(SALT_A)), {"salt": SALT_A})
        self.assertEqual(asyncio.run(SettingsMethods(None).keep_account_salt(SALT_A)), {"salt": ""})


if __name__ == "__main__":
    unittest.main()
