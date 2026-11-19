"""Conditions, as documents of version 3 keep them: a filter condition names a filter type with its
options, a group joins its conditions by "all" or "any", and either may be negated."""

from typing import Any

from .sorting import read_reverse, read_sort_keys
from .values import Read, read_flag, read_open

# Deeper groups are dropped; no editor builds anything near this deep.
MAX_DEPTH = 32


def _read_node(value: dict[str, Any], depth: int) -> dict[str, Any] | None:
    name = value.get("filter")
    if isinstance(name, str) and name:
        options = value.get("options")
        return (
            {"filter": name, "options": options} if isinstance(options, dict) else {"filter": name}
        )
    match = value.get("match")
    if match not in ("all", "any") or depth >= MAX_DEPTH:
        return None
    listed = value.get("conditions") if isinstance(value.get("conditions"), list) else []
    conditions = [c for c in (read_condition(item, depth + 1) for item in listed) if c is not None]
    return {"match": match, "conditions": conditions}


def read_condition(value: Any, depth: int = 0) -> dict[str, Any] | None:
    """A condition; None when it is neither a filter condition nor a group."""
    if not isinstance(value, dict):
        return None
    condition = _read_node(value, depth)
    if condition is not None and read_flag(value.get("negate")):
        condition["negate"] = True
    return condition


FILTER_FIELDS: dict[str, Read] = {
    "condition": read_condition,
    "sort": read_sort_keys,
    "sortReverse": read_reverse,
}


def read_filter(value: Any) -> dict[str, Any]:
    """A filter source's filter: its condition and sort, any other field kept."""
    return read_open(value, FILTER_FIELDS)
