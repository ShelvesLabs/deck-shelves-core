"""Shelf sources. A known kind is rebuilt from its declared fields; a kind this model does not know,
or a known one without the fields it needs, is kept as it is."""

from collections.abc import Callable
from typing import Any

from .sorting import read_reverse, read_sort_keys
from .table import LIMITS
from .trees import Trees
from .values import read_flag, read_one_of

COMBINES = ["union", "intersection"]
ORDER_POLICIES = ["sources", "global", "interleave"]
STORE_FLAGS = ("excludeOwned", "excludeOwnedNonSteam", "hideOwnedNonSteamCloud")
# Deeper composites are kept as they are; the resolver bounds the depth it follows.
MAX_DEPTH = 32

KindRead = Callable[[dict[str, Any], Trees, int], dict[str, Any] | None]


def _text(value: Any, minimum: int = 1) -> bool:
    return isinstance(value, str) and len(value) >= minimum


def _with_child_filter(source: dict[str, Any], raw: dict[str, Any], trees: Trees) -> dict[str, Any]:
    child_filter = trees.tree(raw.get("childFilter"))
    if child_filter is not None:
        source["childFilter"] = child_filter
    return source


def _read_store_kind(raw: dict[str, Any], trees: Trees, _depth: int) -> dict[str, Any]:
    source = _with_child_filter({"type": raw["type"]}, raw, trees)
    for name in STORE_FLAGS:
        flag = read_flag(raw.get(name))
        if flag is not None:
            source[name] = flag
    return source


def _read_entry_order(value: Any) -> dict[str, Any] | None:
    if not isinstance(value, dict):
        return None
    mode = value.get("mode")
    if mode == "inherit":
        return {"mode": "inherit"}
    reverse = read_reverse(value.get("reverse"))
    if mode == "native" and not isinstance(reverse, list):
        return {"mode": "native"} if reverse is None else {"mode": "native", "reverse": reverse}
    if mode != "sort":
        return None
    keys = read_sort_keys(value.get("keys"), ("manual", "random"))
    if keys is None:
        return None
    order: dict[str, Any] = {"mode": "sort", "keys": keys}
    if reverse is not None:
        order["reverse"] = reverse
    return order


def _is_entry_limit(value: Any) -> bool:
    return (
        isinstance(value, (int, float))
        and not isinstance(value, bool)
        and float(value).is_integer()
        and value >= 1
    )


def _read_child(value: Any, trees: Trees, depth: int) -> dict[str, Any] | None:
    source = read_source(value, trees, depth)
    if source is None or source is value:
        return source
    entry_order = _read_entry_order(value.get("entryOrder"))
    if entry_order is not None:
        source["entryOrder"] = entry_order
    if _is_entry_limit(value.get("entryLimit")):
        source["entryLimit"] = int(value["entryLimit"])
    return source


def _read_composite(raw: dict[str, Any], trees: Trees, depth: int) -> dict[str, Any] | None:
    combine = read_one_of(raw.get("combine"), COMBINES)
    if combine is None or depth >= MAX_DEPTH:
        return None
    children = raw.get("sources") if isinstance(raw.get("sources"), list) else []
    read = (_read_child(child, trees, depth + 1) for child in children)
    sources = [source for source in read if source is not None]
    composite = {"type": "composite", "combine": combine, "sources": sources}
    source = _with_child_filter(composite, raw, trees)
    order_policy = read_one_of(raw.get("orderPolicy"), ORDER_POLICIES)
    if order_policy is not None:
        source["orderPolicy"] = order_policy
    return source


def _read_collection(raw: dict[str, Any], trees: Trees, _depth: int) -> dict[str, Any] | None:
    if not _text(raw.get("collectionId"), 0):
        return None
    return _with_child_filter(
        {"type": "collection", "collectionId": raw["collectionId"]}, raw, trees
    )


def _read_tab(raw: dict[str, Any], trees: Trees, _depth: int) -> dict[str, Any] | None:
    if not _text(raw.get("tab")):
        return None
    return _with_child_filter({"type": "tab", "tab": raw["tab"]}, raw, trees)


def _read_provided(raw: dict[str, Any], _trees: Trees, _depth: int) -> dict[str, Any] | None:
    return (
        {"type": raw["type"], "sourceId": raw["sourceId"]} if _text(raw.get("sourceId")) else None
    )


def _read_smart(raw: dict[str, Any], _trees: Trees, _depth: int) -> dict[str, Any] | None:
    mode = raw.get("mode")
    if not _text(mode) or len(mode) > LIMITS["idLength"]:
        return None
    return {"type": "smart", "mode": mode}


def _read_filter(raw: dict[str, Any], trees: Trees, _depth: int) -> dict[str, Any]:
    raw_filter = raw.get("filter")
    return {"type": "filter", "filter": trees.filter({} if raw_filter is None else raw_filter)}


KINDS: dict[str, KindRead] = {
    "collection": _read_collection,
    "tab": _read_tab,
    "filter": _read_filter,
    "external": _read_provided,
    "builtin": _read_provided,
    "smart": _read_smart,
    "wishlist": _read_store_kind,
    "store": _read_store_kind,
    "composite": _read_composite,
}


def read_source(value: Any, trees: Trees, depth: int = 0) -> Any:
    """A shelf's source, or a composite's child at `depth`; None when it is not an object."""
    if not isinstance(value, dict):
        return None
    kind = value.get("type")
    read = KINDS.get(kind) if isinstance(kind, str) else None
    source = read(value, trees, depth) if read else None
    return value if source is None else source
