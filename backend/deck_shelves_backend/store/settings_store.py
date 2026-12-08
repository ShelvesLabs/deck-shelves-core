"""The settings record on disk: the write, the previous copy, the copy in the shared folder, the
reconcile before each read and the recovery from a record that does not read."""

import json
import threading
import time
from collections.abc import Callable
from typing import Any

from ..host import Disk, Host
from ..sanitizer import fields_of, sanitize
from .folders import Folders, store_folders
from .records import (
    FILE,
    MAX_SIZE,
    PREVIOUS,
    Found,
    Origin,
    Record,
    origin_of,
    parse_record,
    record_bytes,
)
from .snapshots import SnapshotArea, sweep


def _same(a: dict[str, Any], b: dict[str, Any]) -> bool:
    # Serialized with sorted keys: equal dictionaries in Python still tell 1 from true.
    return json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def _overtaken(sent: Origin | None, record: Record | None) -> bool:
    """Whether a later save of the same renderer store already wrote the record."""
    kept = record.origin if record else None
    return bool(sent and kept and sent.session == kept.session and sent.order < kept.order)


class SettingsStore:
    """One edition's settings record, mirrored into the line's shared folder."""

    def __init__(
        self,
        host: Host,
        disk: Disk,
        clock: Callable[[], float] = time.time,
        import_step: Callable[[], None] | None = None,
        first_record: bool = True,
    ) -> None:
        self._host = host
        self._disk = disk
        self._clock = clock
        self._import_step = import_step
        self._first_record = first_record
        self._lock = threading.RLock()
        self._recovered = False
        self.folders: Folders = store_folders(host, disk)

    def all_folders(self) -> list[str]:
        shared = self.folders.shared
        return [self.folders.primary] + ([shared] if shared else [])

    def area(self, folder: str) -> SnapshotArea:
        return SnapshotArea(self._disk, folder, self._clock)

    def _find(self, path: str) -> Found:
        try:
            data = self._disk.read(path)
        except OSError:
            return Found(path, unreadable=True)
        if data is None:
            return Found(path)
        try:
            return Found(path, parse_record(data), data=data)
        except (ValueError, RecursionError):
            return Found(path, unreadable=True, data=data)

    def _record_in(self, folder: str) -> Found:
        return self._find(self._disk.join(folder, FILE))

    def _put(self, folder: str, data: bytes, name: str = FILE) -> None:
        """Writes a file through a temporary one named for this process, then renames it."""
        self._disk.make_folder(folder)
        temporary = self._disk.join(folder, f"{name}.{self._host.pid()}.tmp")
        try:
            self._disk.write_new(temporary, data)
            self._disk.replace(temporary, self._disk.join(folder, name))
        except OSError:
            self._disk.remove(temporary)
            raise

    def _next_rev(self, current: Found) -> int:
        if current.record is not None:
            return current.record.rev + 1
        # A record that does not read has no revision; the previous copy's keeps the count.
        previous = self._find(self._disk.join(self.folders.primary, PREVIOUS))
        return previous.record.rev + 1 if current.unreadable and previous.record else 1

    def _set_aside(self, current: Found, snapshot: str | None) -> None:
        area = self.area(self.folders.primary)
        if current.unreadable:
            if current.data is not None:
                area.quarantine(current.data)
            return
        if current.record is None or current.data is None:
            return
        area.take_daily(current.data)
        if snapshot is not None:
            try:
                area.take_safety(snapshot, current.data)
            except OSError as error:
                self._host.log("warning", f"settings: the safety snapshot failed: {error}")
        self._put(self.folders.primary, current.data, PREVIOUS)

    def _mirror(self, record: Record, data: bytes) -> None:
        shared = self.folders.shared
        if shared is None:
            return
        try:
            found = self._record_in(shared)
            if found.record is not None and found.record.rev >= record.rev:
                return
            if found.unreadable and found.data is not None:
                self.area(shared).quarantine(found.data)
            self._put(shared, data)
        except OSError as error:
            self._host.log("warning", f"settings: the shared copy was not written: {error}")

    def _sweep(self) -> None:
        for folder in self.all_folders():
            try:
                sweep(self._disk, folder, self._host.pid(), self._clock)
                self.area(folder).prune_quarantined()
            except OSError as error:
                self._host.log("warning", f"settings: the sweep failed: {error}")

    def write(self, document: Any, snapshot: str | None = None, origin: Any = None) -> bool:
        """Writes the document unless it changes nothing; False when the write failed or a later
        save of the same renderer store already landed."""
        state = sanitize(document)
        sent = origin_of(origin)
        with self._lock:
            current = self._record_in(self.folders.primary)
            if _overtaken(sent, current.record):
                self._host.log("warning", "settings: refused a save older than the record")
                return False
            if current.record is not None and _same(current.record.state, state):
                return True
            # A write without an origin, as a restore or a reset makes, keeps the record's.
            kept = sent or (current.record.origin if current.record else None)
            record = Record(state, self._next_rev(current), int(self._clock() * 1000), kept)
            data = record_bytes(record)
            if len(data) > MAX_SIZE:
                self._host.log("error", "settings: refused a document over 16 MiB")
                return False
            temporary = self._disk.join(self.folders.primary, f"{FILE}.{self._host.pid()}.tmp")
            try:
                self._disk.make_folder(self.folders.primary)
                self._disk.write_new(temporary, data)
                self._set_aside(current, snapshot)
                self._disk.replace(temporary, current.path)
            except OSError as error:
                self._disk.remove(temporary)
                self._host.log("error", f"settings: the write failed: {error}")
                return False
            self._mirror(record, data)
            self._sweep()
            return True

    def _reconcile(self) -> None:
        folders = self.all_folders()
        found = [self._record_in(folder) for folder in folders]
        readable = [copy for copy in found if copy.record is not None]
        if not readable:
            return
        # The highest revision wins; max keeps the first of equals, and the primary is first.
        winner = max(readable, key=lambda copy: copy.record.rev)
        for folder, copy in zip(folders, found, strict=True):
            if copy is winner or (copy.record is not None and copy.record.rev >= winner.record.rev):
                continue
            if copy.unreadable:
                if copy.data is not None:
                    self.area(folder).quarantine(copy.data)
                self._recovered = True
            self._put(folder, winner.data)

    def _recover(self, found: Found) -> dict[str, Any]:
        area = self.area(self.folders.primary)
        self._recovered = True
        self._host.log("warning", "settings: the record did not read; restored from a copy")
        try:
            if found.data is not None:
                area.quarantine(found.data)
        except OSError as error:
            self._host.log("warning", f"settings: the quarantine failed: {error}")
        previous = self._find(self._disk.join(self.folders.primary, PREVIOUS))
        if previous.record is not None:
            return sanitize(previous.record.state)
        return sanitize(area.newest_state() or {})

    def read(self) -> dict[str, Any]:
        """The document after reconciling the folders, recovered when the record does not read."""
        with self._lock:
            try:
                self._reconcile()
            except OSError as error:
                self._host.log("warning", f"settings: the reconcile failed: {error}")
            found = self._record_in(self.folders.primary)
            if found.record is not None:
                return sanitize(found.record.state)
            return self._recover(found) if found.unreadable else sanitize({})

    @property
    def disk(self) -> Disk:
        return self._disk

    def clock(self) -> float:
        return self._clock()

    def pid(self) -> int:
        return self._host.pid()

    def log(self, level: str, message: str) -> None:
        self._host.log(level, message)

    def exists(self, path: str) -> bool:
        try:
            return self._disk.read(path) is not None
        except OSError:
            return False

    def remove(self, path: str) -> bool:
        if not self.exists(path):
            return False
        try:
            self._disk.remove(path)
            return True
        except OSError:
            return False

    def _current_bytes(self) -> bytes | None:
        found = self._record_in(self.folders.primary)
        return found.data if found.record is not None else None

    def snapshot_now(self, kind: str) -> None:
        """A snapshot of the record as it is, of a user-made kind; nothing without a record."""
        with self._lock:
            data = self._current_bytes()
            try:
                if data is not None:
                    self.area(self.folders.primary).take(data, kind)
            except OSError as error:
                self._host.log("warning", f"settings: the snapshot failed: {error}")

    def safety_now(self, requested: str) -> None:
        """The safety snapshot a risky action asks for, before it."""
        with self._lock:
            data = self._current_bytes()
            try:
                if data is not None:
                    self.area(self.folders.primary).take_safety(requested, data)
            except OSError as error:
                self._host.log("warning", f"settings: the safety snapshot failed: {error}")

    def was_recovered(self) -> bool:
        """Whether a read recovered the settings since the last time this was asked."""
        with self._lock:
            recovered, self._recovered = self._recovered, False
            return recovered

    def reset(self) -> dict[str, Any]:
        """Writes the defaults, keeping the fields no reset touches, and returns them."""
        with self._lock:
            current = self.read()
            kept = {name: current[name] for name in fields_of("notExported") if name in current}
            document = sanitize(kept)
            self.write(document)
            return document

    def start(self) -> None:
        """Sweeps leftovers and, on the first start, writes the first record."""
        with self._lock:
            self._sweep()
            first = self._record_in(self.folders.primary)
            if self._first_record and first.record is None and not first.unreadable:
                if self._import_step is not None:
                    self._import_step()
                self.write(self.read())

    def unload(self) -> None:
        """Copies the record into the shared folder once more, when the copy there is older."""
        with self._lock:
            found = self._record_in(self.folders.primary)
            if found.record is not None and found.data is not None:
                self._mirror(found.record, found.data)
