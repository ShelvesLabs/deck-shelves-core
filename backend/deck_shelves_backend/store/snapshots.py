"""The snapshot area of a store folder: daily and safety snapshots, quarantined copies, pruning and
the sweep of leftovers an interrupted write leaves."""

import calendar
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
AUTOMATIC = {None, "pre-profile", "account-switch", "pre-restore"}
KEEP_DAYS = 7
MAX_SNAPSHOTS = 10
MAX_QUARANTINED = 3
LEFTOVER_AGE = 600


@dataclass(frozen=True)
class Snapshot:
    name: str
    taken: float
    kind: str | None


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

    def _free_name(self, kind: str | None) -> str:
        now = self._clock()
        stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime(now))
        suffix = f"-{kind}" if kind else ""
        taken = {name for name, _ in self._disk.listing(self._folder)}
        name = f"settings-{stamp}{suffix}.json"
        millis = int(now * 1000) % 1000
        while name in taken:
            name = f"settings-{stamp}{suffix}-{millis:03d}.json"
            millis = (millis + 1) % 1000
        return name

    def take(self, data: bytes, kind: str | None) -> None:
        """Keeps a byte copy of a record, then prunes."""
        self._disk.make_folder(self._folder)
        self._disk.write_new(self._disk.join(self._folder, self._free_name(kind)), data)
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

    def prune_quarantined(self) -> None:
        horizon = self._clock() - KEEP_DAYS * DAY
        copies = self.quarantined()
        self._remove([s for s in copies if s.taken < horizon] + copies[:-MAX_QUARANTINED])


def sweep(disk: Disk, folder: str, pid: int, clock: Callable[[], float]) -> None:
    """Removes the temporary files of interrupted writes, never this process's or a recent one."""
    for name, modified in disk.listing(folder):
        match = TEMPORARY.fullmatch(name)
        if not match or match.group(1) == str(pid):
            continue
        if clock() - modified > LEFTOVER_AGE:
            disk.remove(disk.join(folder, name))
