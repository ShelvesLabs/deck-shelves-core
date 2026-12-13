import asyncio
import json
import tempfile
import unittest
from pathlib import Path

from deck_shelves_backend.data import data_place
from deck_shelves_backend.host import LocalDisk
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.store import SettingsStore
from deck_shelves_backend.store.files import UserFiles

from .test_data import DataHost, needs_library
from .test_store import NOW

try:
    from deck_shelves_backend.data.history import HISTORY
except ImportError:
    HISTORY = ()

FIXTURES = Path(__file__).resolve().parents[2] / "test" / "fixtures" / "history" / "datasets.json"
ACCOUNT = "0123456789abcdef"


def fixtures():
    return json.loads(FIXTURES.read_text("utf-8"))


@needs_library
class Datasets(unittest.TestCase):
    def setUp(self):
        self.known = {dataset.id: dataset for dataset in HISTORY}

    def test_declares_the_renderers_datasets(self):
        self.assertEqual([dataset.id for dataset in HISTORY], fixtures()["ids"])

    def test_takes_and_refuses_the_shared_values(self):
        for name, values in fixtures()["values"].items():
            validate = self.known[name].validate
            for value in values["valid"]:
                self.assertTrue(validate(value), (name, value))
            for value in values["invalid"]:
                self.assertFalse(validate(value), (name, value))

    def test_joins_two_devices_as_the_renderer_does(self):
        for case in fixtures()["joins"]:
            merge = self.known[case["dataset"]].merge
            self.assertEqual(merge(case["stored"], case["incoming"]), case["joined"])

    def test_a_first_join_takes_what_comes(self):
        for case in fixtures()["joins"]:
            merge = self.known[case["dataset"]].merge
            self.assertEqual(merge(None, case["joined"]), case["joined"])


@needs_library
class Forwarded(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name).resolve()
        host = DataHost(root)
        store = SettingsStore(host, LocalDisk(), clock=lambda: NOW)
        files = UserFiles(host, store.all_folders(), clock=lambda: NOW)
        self.methods = SettingsMethods(store, None, files, data=data_place(host))

    def tearDown(self):
        self.tmp.cleanup()

    def call(self, method, **args):
        return asyncio.run(self.methods.data_call(method, args))

    def test_writes_and_reads_a_history_document_in_the_data_folder(self):
        key = f"ds.rewind:{ACCOUNT}:2026"
        value = {"version": 1, "revision": 1, "updatedAt": NOW, "value": {"year": 2026}}
        self.assertTrue(self.call("data_commit", changes=[{"key": key, "value": value}])["ok"])
        self.assertEqual(self.call("data_read", key=key)["value"], value)
        self.assertEqual(self.call("data_list")["keys"], [key])

    def test_never_reaches_the_settings_or_the_points(self):
        for method, args in [
            ("data_read", {"key": "ds.settings"}),
            ("data_write", {"key": "_journal", "value": {}}),
            ("data_commit", {"changes": [{"key": "ds.settings", "value": None}]}),
            ("data_snapshot", {"kind": "manual"}),
            ("data_restore", {"id": "x"}),
            ("data_history_query", {"dataset": "ds.settings", "query": {}}),
        ]:
            self.assertEqual(self.call(method, **args)["code"], "invalid-key", method)

    def test_a_reset_takes_the_history_alone_and_no_restore_point(self):
        key = f"ds.games:{ACCOUNT}"
        value = {"version": 1, "revision": 1, "updatedAt": NOW, "value": {"apps": {}}}
        self.call("data_commit", changes=[{"key": key, "value": value}])
        asked = {"datasets": ["ds.games", "ds.settings"], "withoutRestorePoint": False}
        self.assertTrue(self.call("data_reset", options=asked)["ok"])
        self.assertEqual(self.call("data_list")["keys"], [])
        self.assertEqual(asyncio.run(self.methods.list_backups())["backups"], [])

    def test_a_history_change_names_its_account(self):
        refused = self.call("data_history_remove", dataset="ds.usage", range=None)
        self.assertEqual(refused["code"], "invalid-key")
        removed = self.call("data_history_remove", dataset="ds.usage", account=ACCOUNT)
        self.assertTrue(removed["ok"])

    def test_writes_records_and_answers_a_range(self):
        record = {
            "metric": "card",
            "kind": "count",
            "period": "2026-12-10",
            "value": 2,
            "at": 1765400000000,
            "origin": {"device": "d", "epoch": 0},
        }
        part = {"id": "2026-12", "records": [record], "coverage": []}
        written = self.call("data_history_write", dataset="ds.usage", account=ACCOUNT, parts=[part])
        self.assertTrue(written["ok"], written)
        query = {
            "account": ACCOUNT,
            "range": {"from": "2026-12-01", "to": "2026-12-31"},
            "metrics": ["card"],
        }
        answered = self.call("data_history_query", dataset="ds.usage", query=query)
        self.assertEqual(answered["results"][0]["value"], 2)

    def test_without_the_data_folder_nothing_is_reached(self):
        off = SettingsMethods(self.methods._store)
        self.assertEqual(asyncio.run(off.data_call("data_list", {}))["code"], "unavailable")


if __name__ == "__main__":
    unittest.main()
