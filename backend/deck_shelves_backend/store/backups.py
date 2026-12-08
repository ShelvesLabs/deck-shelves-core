"""The snapshot list and the files the user moves settings with: create, restore, delete, delete
all, export and import a snapshot, and the full export. Every action is best-effort: a failure
answers false or a reason and changes nothing."""

import json
from typing import Any

from ..sanitizer import fields_of
from .files import UserFiles, read_at_most
from .records import MAX_SIZE
from .settings_store import SettingsStore
from .snapshots import is_snapshot_name, sweep

# A write that young may be under way, in this copy or another.
CLEAR_GRACE = 5


class Backups:
    def __init__(self, store: SettingsStore, files: UserFiles) -> None:
        self._store = store
        self._files = files

    def _area(self, folder: str | None = None):
        return self._store.area(folder or self._store.folders.primary)

    def listing(self) -> dict[str, Any]:
        quarantined = sum(len(self._area(f).quarantined()) for f in self._store.all_folders())
        return {"backups": self._area().entries(), "quarantined": quarantined}

    def create(self) -> dict[str, Any]:
        self._store.snapshot_now("manual")
        return {"ok": True, "backups": self._area().entries()}

    def create_safety(self, kind: Any) -> dict[str, Any]:
        self._store.safety_now(str(kind or "import"))
        return {"ok": True, "backups": self._area().entries()}

    def restore(self, name: Any) -> dict[str, Any]:
        name = str(name or "")
        if not is_snapshot_name(name):
            return {"ok": False, "error": "invalid_name"}
        area = self._area()
        if not self._store.exists(area.path(name)):
            return {"ok": False, "error": "not_found"}
        state = area.state_of(name)
        if state is None:
            return {"ok": False, "error": "invalid_backup"}
        # The normal write, after a snapshot of what the restore replaces.
        self._store.write(state, snapshot="restore")
        return {"ok": True, "state": self._store.read()}

    def delete(self, name: Any) -> dict[str, Any]:
        name = str(name or "")
        area = self._area()
        removed = is_snapshot_name(name) and self._store.remove(area.path(name))
        return {"ok": removed, "backups": area.entries()}

    def clear(self) -> dict[str, Any]:
        removed = 0
        store = self._store
        for folder in store.all_folders():
            try:
                removed += self._area(folder).remove_all()
                removed += sweep(store.disk, folder, store.pid(), store.clock, CLEAR_GRACE)
            except OSError as error:
                store.log("warning", f"settings: delete all failed: {type(error).__name__}")
        return {"ok": True, "removed": removed, "backups": self._area().entries()}

    def export_snapshot(self, name: Any, destination: Any) -> bool:
        """The snapshot's document without the fields that never leave the device."""
        name = str(name or "")
        target = self._files.allowed(destination)
        state = self._area().state_of(name) if is_snapshot_name(name) else None
        if state is None or not target:
            return False
        return self._files.write_text(target, _exported(state))

    def import_snapshot(self, source: Any) -> dict[str, Any]:
        path = self._files.allowed(source)
        ok = False
        if path:
            try:
                data = read_at_most(path, MAX_SIZE)
                value = json.loads(data.decode("utf-8"))
                state = value.get("state") if isinstance(value.get("state"), dict) else value
                if isinstance(state, dict) and ("enabled" in state or "shelves" in state):
                    self._area().take(data, "import")
                    ok = True
            except (OSError, ValueError, AttributeError):
                ok = False
        return {"ok": ok, "backups": self._area().entries()}

    def export_settings(self, destination: Any) -> bool:
        """The whole document without the fields that never leave the device."""
        target = self._files.allowed(destination)
        if not target:
            return False
        return self._files.write_text(target, _exported(self._store.read()))


def _exported(state: dict[str, Any]) -> str:
    kept = {k: v for k, v in state.items() if k not in fields_of("notExported")}
    return json.dumps({"state": kept}, ensure_ascii=False, indent=2)
