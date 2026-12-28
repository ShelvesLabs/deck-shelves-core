import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.store import files
from deck_shelves_backend.store.files import UserFiles

from .test_store import Host


class FolderListing(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name).resolve()
        self.home = self.root / "home"
        self.downloads = self.home / "Downloads"
        self.downloads.mkdir(parents=True)
        self.methods = SettingsMethods(None, None, UserFiles(Host(self.root), []))  # type: ignore[arg-type]

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, *names):
        for name in names:
            path = self.home / name
            if name.endswith("/"):
                path.mkdir(parents=True)
            else:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("{}")

    def listed(self, path="~/Downloads", **asked):
        return asyncio.run(self.methods.list_folder(path, **asked))

    def names(self, answer):
        return [(entry["name"], entry["folder"]) for entry in answer["entries"]]

    def test_lists_folders_first_then_files_by_name_without_hidden_ones(self):
        self.put(
            "Downloads/b.json",
            "Downloads/A.json",
            "Downloads/zeta/",
            "Downloads/Alpha/",
            "Downloads/.hidden/",
            "Downloads/.secret.json",
        )
        answer = self.listed()
        self.assertEqual(answer["path"], str(self.downloads))
        self.assertEqual(
            self.names(answer),
            [("Alpha", True), ("zeta", True), ("A.json", False), ("b.json", False)],
        )
        self.assertEqual(answer["entries"][0]["path"], str(self.downloads / "Alpha"))
        self.assertFalse(answer["truncated"])

    def test_keeps_files_of_the_extensions_whatever_their_case(self):
        self.put("Downloads/a.JSON", "Downloads/b.slvault", "Downloads/c.png", "Downloads/d/")
        answer = self.listed(extensions=["json", ".SLVAULT"])
        self.assertEqual(self.names(answer), [("d", True), ("a.JSON", False), ("b.slvault", False)])

    def test_lists_only_folders_when_asked(self):
        self.put("Downloads/a.json", "Downloads/d/")
        self.assertEqual(self.names(self.listed(folders_only=True)), [("d", True)])

    def test_takes_a_folder_by_its_full_path(self):
        self.put("Downloads/old/a.json")
        answer = self.listed(str(self.downloads / "old"))
        self.assertEqual(self.names(answer), [("a.json", False)])
        self.assertEqual(answer["parent"], str(self.downloads))

    def test_answers_the_users_folders_for_no_path_or_one_outside_them(self):
        self.put("Pictures/", "Documents/", "notes.json", "elsewhere/")
        for path in ("", "~", str(self.root), "~/elsewhere", os.path.abspath(os.sep)):
            answer = self.listed(path)
            self.assertEqual(answer["path"], "")
            self.assertIsNone(answer["parent"])
            self.assertEqual(
                self.names(answer), [("Documents", True), ("Downloads", True), ("Pictures", True)]
            )
        self.assertEqual(self.listed("")["entries"][1]["path"], str(self.downloads))

    def test_goes_from_one_of_the_users_folders_up_to_all_of_them(self):
        self.assertEqual(self.listed()["parent"], "")

    def test_refuses_a_symbolic_link_out_of_the_users_folders(self):
        self.put("elsewhere/secret.json")
        os.symlink(self.home / "elsewhere", self.downloads / "out")
        os.symlink(self.home / "elsewhere" / "secret.json", self.downloads / "secret.json")
        self.assertEqual(self.names(self.listed()), [])
        self.assertEqual(self.listed("~/Downloads/out")["path"], "")

    def test_follows_one_of_the_users_folders_that_is_a_link_to_another_place(self):
        self.put("card/a.json")
        os.symlink(self.home / "card", self.home / "Documents")
        answer = self.listed("~/Documents")
        self.assertEqual(answer["path"], str(self.home / "card"))
        self.assertEqual(self.names(answer), [("a.json", False)])

    def test_cuts_a_long_folder_and_says_so(self):
        with mock.patch.object(files, "MOST_ENTRIES", 2):
            self.put("Downloads/a.json", "Downloads/b.json", "Downloads/c.json")
            answer = self.listed()
        self.assertEqual(self.names(answer), [("a.json", False), ("b.json", False)])
        self.assertTrue(answer["truncated"])

    def test_answers_the_error_for_a_missing_or_unreadable_folder(self):
        self.put("Downloads/a.json")
        self.assertEqual(self.listed("~/Downloads/gone"), {"ok": False, "error": "not_found"})
        self.assertEqual(self.listed("~/Downloads/a.json"), {"ok": False, "error": "not_found"})
        with mock.patch.object(files.os, "scandir", side_effect=PermissionError):
            self.assertEqual(self.listed(), {"ok": False, "error": "unreadable"})

    def test_refuses_a_path_no_file_can_have(self):
        inside = str(self.downloads)
        for path in (
            "\0",
            "~/Downloads\0",
            f"{inside}/a\0b",
            f"{inside}/\0/..",
            f"{inside}/\ud800",
        ):
            self.assertEqual(self.listed(path), {"ok": False, "error": "not_found"})

    def test_answers_without_listing_when_asked_with_no_path(self):
        with mock.patch.object(files.os, "scandir", side_effect=AssertionError):
            self.assertEqual(self.names(self.listed("")), [("Downloads", True)])
        without = SettingsMethods(None)  # type: ignore[arg-type]
        self.assertEqual(
            asyncio.run(without.list_folder("~")), {"ok": False, "error": "unavailable"}
        )


if __name__ == "__main__":
    unittest.main()
