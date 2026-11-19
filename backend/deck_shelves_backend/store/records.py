"""The record the backend keeps for the document: the state, its revision and its write time."""

import json
import math
from dataclasses import dataclass
from typing import Any

FILE = "settings.json"
PREVIOUS = "settings.json.bak"


class UnreadableRecord(ValueError):
    """Bytes that hold neither a record nor a document."""


@dataclass(frozen=True)
class Record:
    state: dict[str, Any]
    rev: int
    # Milliseconds since the epoch, as the renderer counts time.
    updated_at: int


@dataclass(frozen=True)
class Found:
    """What a folder holds for the record: a record, nothing, or a file that does not read."""

    path: str
    record: Record | None = None
    unreadable: bool = False
    data: bytes | None = None


def _count(value: Any) -> int:
    number = isinstance(value, (int, float)) and not isinstance(value, bool)
    return int(value) if number and math.isfinite(value) else 0


def parse_record(data: bytes) -> Record | None:
    """A record, or None when it holds no document; raises a ValueError when it does not read.

    A flat document from releases before the wrapper reads as revision 0 written at time 0.
    """
    value = json.loads(data.decode("utf-8"))
    if not isinstance(value, dict):
        raise UnreadableRecord(type(value).__name__)
    if "state" not in value:
        return Record(value, 0, 0)
    if not isinstance(value["state"], dict):
        return None
    return Record(value["state"], max(_count(value.get("rev")), 0), _count(value.get("updatedAt")))


def record_bytes(record: Record) -> bytes:
    body = {"state": record.state, "rev": record.rev, "updatedAt": record.updated_at}
    return json.dumps(body, ensure_ascii=False).encode("utf-8")
