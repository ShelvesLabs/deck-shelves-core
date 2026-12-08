"""The snapshot area of a store folder: daily and safety snapshots, quarantined copies, pruning and
the sweep of leftovers an interrupted write leaves."""

import calendar
import json
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from ..host import Disk
from .records import FILE, parse_record

BACKUPS = "backups"
DAY = 86_400
NAME = re.compile(r"settings-(\d{8}-\d{6})(?:-([a-z][a-z-]*?))?(?:-(\d{3}))?\.json")
# The record's and the previous copy's temporary files, with the writing process's id when they
# have one.
TEMPORARY = re.compile(re.escape(FILE) + r"(?:\.bak)?(?:\.(\d+))?\.tmp")
CORRUPT = "corrupt"

# Requested kind -> the snapshot's kind and the shortest gap between two of that kind, in seconds.
SAFETY = {
    "import": ("pre-import", 0),
    "profile": ("pre-profile", 60),
    "account": ("account-switch", 0),
    "restore": ("pre-restore", 0),
}
AUTOMATIC = {None, "pre-profile", "account-switch"}
KEEP_DAYS = 7
MAX_SNAPSHOTS = 10
MAX_QUARANTINED = 3
LEFTOVER_AGE = 600


@dataclass(frozen=True)
class Snapshot:
    name: str
    taken: float
    kind: str | None


def is_snapshot_name(name: str) -> bool:
    """A file name of the snapshot form, with no way out of the snapshot folder."""
    return (
        bool(name)
        and not any(part in name for part in ("/", "\\", ".."))
        and name.startswith("settings-")
        and name.endswith(".json")
    )


def _state_in(value: Any) -> dict[str, Any] | None:
    """The state of a record, or the bare document; None when neither is an object."""
    state = (
        value.get("state")
        if isinstance(value, dict) and isinstance(value.get("state"), dict)
        else value
    )
    return state if isinstance(state, dict) else None


def _summary(data: bytes) -> dict[str, int]:
    try:
        value = json.loads(data.decode("utf-8"))
    except ValueError:
        value = None
    state = _state_in(value) or {}

    def count(key: str) -> int:
        found = state.get(key)
        return len(found) if isinstance(found, list) else 0

    return {
        "shelves": count("shelves"),
        "smartShelves": count("smartShelves"),
        "profiles": count("profiles"),
        "filters": count("savedFilters"),
    }


def _quarantined(name: str) -> bool:
    match = NAME.fullmatch(name)
    return match is not None and match.group(2) == CORRUPT


def _parse(name: str) -> Snapshot | None:
    match = NAME.fullmatch(name)
    if not match:
        return None
    taken = calendar.timegm(time.strptime(match.group(1), "%Y%m%d-%H%M%S"))
    return Snapshot(name, taken + int(match.group(3) or 0) / 1000, match.group(2))


class SnapshotArea:
    """The `backups` folder next to one store folder's record."""

    def __init__(self, disk: Disk, folder: str, clock: Callable[[], float]) -> None:
        self._disk = disk
        self._folder = disk.join(folder, BACKUPS)
        self._clock = clock

    def _all(self) -> list[Snapshot]:
        found = (_parse(name) for name, _ in self._disk.listing(self._folder))
        return sorted((s for s in found if s is not None), key=lambda s: s.taken)

    def snapshots(self) -> list[Snapshot]:
        """Every snapshot, oldest first; quarantined copies are not snapshots."""
        return [s for s in self._all() if s.kind != CORRUPT]

    def quarantined(self) -> list[Snapshot]:
        return [s for s in self._all() if s.kind == CORRUPT]

    def _free_name(self, kind: str | None, at: float | None = None) -> str:
        now = self._clock() if at is None else at
        stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime(now))
        suffix = f"-{kind}" if kind else ""
        taken = {name for name, _ in self._disk.listing(self._folder)}
        name = f"settings-{stamp}{suffix}.json"
        millis = int(now * 1000) % 1000
        while name in taken:
            name = f"settings-{stamp}{suffix}-{millis:03d}.json"
            millis = (millis + 1) % 1000
        return name

    def take(self, data: bytes, kind: str | None, at: float | None = None) -> None:
        """Keeps a byte copy of a record, then prunes. A copy taken for an earlier time carries it
        in its name and as its file's time, which the list shows."""
        self._disk.make_folder(self._folder)
        path = self._disk.join(self._folder, self._free_name(kind, at))
        self._disk.write_new(path, data)
        if at is not None:
            self._disk.set_modified(path, at)
        self.prune()

    def take_daily(self, data: bytes) -> None:
        """A daily snapshot, unless the newest daily one is less than a day old."""
        dailies = [s for s in self.snapshots() if s.kind is None]
        if not dailies or self._clock() - dailies[-1].taken >= DAY:
            self.take(data, None)

    def take_safety(self, requested: str, data: bytes) -> None:
        """The snapshot a risky action asks for; an unknown kind counts as an import."""
        kind, gap = SAFETY.get(requested, SAFETY["import"])
        same = [s for s in self.snapshots() if s.kind == kind]
        if gap and same and self._clock() - same[-1].taken < gap:
            return
        self.take(data, kind)

    def quarantine(self, data: bytes) -> None:
        """Sets an unreadable record's bytes aside, never as the previous copy."""
        self.take(data, CORRUPT)
        self.prune_quarantined()

    def newest_state(self) -> dict[str, Any] | None:
        """The state of the newest snapshot that holds a non-empty one."""
        for snapshot in reversed(self.snapshots()):
            try:
                data = self._disk.read(self._disk.join(self._folder, snapshot.name))
                record = parse_record(data) if data is not None else None
            except (OSError, ValueError):
                continue
            if record is not None and record.state:
                return record.state
        return None

    def _remove(self, snapshots: list[Snapshot]) -> None:
        for snapshot in snapshots:
            self._disk.remove(self._disk.join(self._folder, snapshot.name))

    def prune(self) -> None:
        """Automatic snapshots older than a week go; past the cap, automatic ones go first."""
        horizon = self._clock() - KEEP_DAYS * DAY
        old = [s for s in self.snapshots() if s.kind in AUTOMATIC and s.taken < horizon]
        self._remove(old)
        kept = self.snapshots()
        surplus = len(kept) - MAX_SNAPSHOTS
        if surplus > 0:
            order = [s for s in kept if s.kind in AUTOMATIC] + [
                s for s in kept if s.kind not in AUTOMATIC
            ]
            self._remove(order[:surplus])

    def entries(self) -> list[dict[str, Any]]:
        """Every file of the snapshot form but the quarantined copies, newest name first, with its
        time, size and counts."""
        names = sorted(
            (
                n
                for n, _ in self._disk.listing(self._folder)
                if n.startswith("settings-") and n.endswith(".json") and not _quarantined(n)
            ),
            reverse=True,
        )
        times = dict(self._disk.listing(self._folder))
        out = []
        for name in names:
            try:
                data = self._disk.read(self._disk.join(self._folder, name))
            except OSError:
                continue
            if data is None:
                continue
            out.append(
                {
                    "name": name,
                    "mtime": int(times.get(name, 0)),
                    "size": len(data),
                    "summary": _summary(data),
                }
            )
        return out

    def state_of(self, name: str) -> dict[str, Any] | None:
        """The state a snapshot holds, or None when it holds no non-empty one."""
        try:
            data = self._disk.read(self._disk.join(self._folder, name))
            value = json.loads(data.decode("utf-8")) if data is not None else None
        except (OSError, ValueError):
            return None
        return _state_in(value) or None

    def path(self, name: str) -> str:
        return self._disk.join(self._folder, name)

    def remove_all(self) -> int:
        """Every snapshot and quarantined copy; answers how many went."""
        removed = 0
        for name, _ in self._disk.listing(self._folder):
            if name.startswith("settings-") and name.endswith(".json"):
                self._disk.remove(self._disk.join(self._folder, name))
                removed += 1
        return removed

    def prune_quarantined(self) -> None:
        horizon = self._clock() - KEEP_DAYS * DAY
        copies = self.quarantined()
        self._remove([s for s in copies if s.taken < horizon] + copies[:-MAX_QUARANTINED])


def sweep(
    disk: Disk, folder: str, pid: int, clock: Callable[[], float], age: float = LEFTOVER_AGE
) -> int:
    """Removes the temporary files of interrupted writes, never this process's or a recent one;
    answers how many went."""
    removed = 0
    for name, modified in disk.listing(folder):
        match = TEMPORARY.fullmatch(name)
        if not match or match.group(1) == str(pid):
            continue
        if clock() - modified > age:
            disk.remove(disk.join(folder, name))
            removed += 1
    return removed
