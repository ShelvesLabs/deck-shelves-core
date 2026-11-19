"""The method set an edition's runner exposes to the renderer."""

import asyncio
from typing import Any

from .host import Host, LocalDisk
from .store import SettingsStore


class SettingsMethods:
    """The settings methods. Each runs off the event loop, so that a slow disk or a large document
    never holds the backend's other calls."""

    def __init__(self, store: SettingsStore) -> None:
        self._store = store

    async def get_settings(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._store.read)

    async def set_settings(self, settings: Any, snapshot: str | None = None) -> bool:
        return await asyncio.to_thread(self._store.write, settings, snapshot)

    async def was_settings_recovered(self) -> bool:
        return await asyncio.to_thread(self._store.was_recovered)

    async def reset_settings(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._store.reset)


def settings_methods(host: Host) -> tuple[SettingsMethods, SettingsStore]:
    """The settings methods over the disk, and their store for the runner's start and unload."""
    store = SettingsStore(host, LocalDisk())
    return SettingsMethods(store), store
