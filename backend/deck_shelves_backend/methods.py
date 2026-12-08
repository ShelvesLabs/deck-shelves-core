"""The method set an edition's runner exposes to the renderer."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from . import __version__
from .earlier_line import EarlierImport
from .host import Host, LocalDisk
from .network import LONGEST_MS, Network
from .store import SettingsStore
from .store.account_salt import AccountSalt
from .store.backups import Backups
from .store.files import UserFiles
from .system import System

# The store search sends seven requests at once.
REQUESTS_AT_ONCE = 8


class SettingsMethods:
    """The settings methods. Each runs off the event loop, so that a slow disk or a large document
    never holds the backend's other calls; requests on threads of their own, so that a slow network
    never holds a settings call."""

    def __init__(
        self,
        store: SettingsStore,
        salt: AccountSalt | None = None,
        files: UserFiles | None = None,
        earlier: EarlierImport | None = None,
        system: System | None = None,
        network: Network | None = None,
    ) -> None:
        self._store = store
        self._network = network
        self._requests = ThreadPoolExecutor(REQUESTS_AT_ONCE, thread_name_prefix="request")
        self._system = system
        self._salt = salt
        self._files = files
        self._earlier = earlier
        self._backups = Backups(store, files) if files else None

    async def core_version(self) -> str:
        """The core this backend is, so an edition can check it embeds the bundle's own."""
        return __version__

    async def get_settings(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._store.read)

    async def set_settings(
        self, settings: Any, snapshot: str | None = None, origin: Any = None
    ) -> bool:
        return await asyncio.to_thread(self._store.write, settings, snapshot, origin)

    async def was_settings_recovered(self) -> bool:
        return await asyncio.to_thread(self._store.was_recovered)

    async def reset_settings(self) -> dict[str, Any]:
        return await asyncio.to_thread(self._store.reset)

    async def keep_account_salt(self, salt: Any = "") -> dict[str, str]:
        """The device's salt, kept beside the settings record and never inside it; "" when none."""
        kept = await asyncio.to_thread(self._salt.offer, salt) if self._salt else None
        return {"salt": kept or ""}

    async def list_backups(self) -> dict[str, Any]:
        return await self._backup("listing")

    async def create_backup(self) -> dict[str, Any]:
        return await self._backup("create")

    async def create_safety_snapshot(self, kind: Any = "import") -> dict[str, Any]:
        return await self._backup("create_safety", kind)

    async def restore_backup(self, name: Any = "") -> dict[str, Any]:
        return await self._backup("restore", name)

    async def delete_backup(self, name: Any = "") -> dict[str, Any]:
        return await self._backup("delete", name)

    async def clear_backups(self) -> dict[str, Any]:
        return await self._backup("clear")

    async def export_backup(self, name: Any = "", dest: Any = "") -> bool:
        return bool(await self._backup("export_snapshot", name, dest))

    async def import_backup(self, src_path: Any = "") -> dict[str, Any]:
        return await self._backup("import_snapshot", src_path)

    async def export_settings(self, dest_path: Any = "") -> bool:
        return bool(await self._backup("export_settings", dest_path))

    async def write_json_file(self, path: Any = "", content: Any = "") -> bool:
        return bool(self._files) and await asyncio.to_thread(self._files.write_json, path, content)

    async def read_json_file(self, path: Any = "") -> dict[str, Any]:
        if not self._files:
            return {"ok": False}
        return await asyncio.to_thread(self._files.read_json, path)

    async def default_folder(self) -> str:
        return self._files.default_folder() if self._files else ""

    async def pictures_folder(self) -> str:
        return self._files.pictures_folder() if self._files else ""

    async def read_image(self, path: Any = "") -> dict[str, Any]:
        if not self._files:
            return {"ok": False}
        return await asyncio.to_thread(self._files.read_image, path)

    async def system_info(self) -> dict[str, Any]:
        if self._system is None:
            return {"supported": False}
        return await asyncio.to_thread(self._system.system_info)

    async def hardware_info(self) -> dict[str, Any]:
        if self._system is None:
            return {"supported": False}
        return await asyncio.to_thread(self._system.hardware_info)

    async def request(
        self,
        address: Any = "",
        method: Any = "GET",
        headers: Any = None,
        body: Any = None,
        timeout_ms: Any = LONGEST_MS,
    ) -> dict[str, Any]:
        """An HTTPS GET to one of the online features' hosts: the answer, or the failure."""
        if self._network is None:
            return {"failure": "offline", "message": "no network"}
        return await asyncio.get_running_loop().run_in_executor(
            self._requests, self._network.request, address, method, headers, body, timeout_ms
        )

    async def earlier_import_marker(self) -> dict[str, Any] | None:
        """When and from which earlier record the settings were imported; None before."""
        return await asyncio.to_thread(self._earlier.marker) if self._earlier else None

    async def earlier_settings(self) -> dict[str, Any] | None:
        return await asyncio.to_thread(self._earlier.summary) if self._earlier else None

    async def import_earlier_settings(self) -> dict[str, Any]:
        if self._earlier is None:
            return {"ok": False, "error": "not_found"}
        return await asyncio.to_thread(self._earlier.again)

    async def _backup(self, action: str, *args: Any) -> Any:
        if self._backups is None:
            return {"ok": False}
        return await asyncio.to_thread(getattr(self._backups, action), *args)


def settings_methods(
    host: Host, *, fixture_build: bool = False
) -> tuple[SettingsMethods, SettingsStore]:
    """The settings methods over the disk, and their store for the runner's start and unload.

    A build on fixture data writes no first record and neither imports the earlier line nor marks
    it as imported, so a later build on the same folders still finds it to import.
    """
    disk = LocalDisk()
    store = SettingsStore(
        host,
        disk,
        import_step=None if fixture_build else lambda: earlier.run(),
        first_record=not fixture_build,
    )
    salt = AccountSalt(host, disk, store.folders)
    earlier = None if fixture_build else EarlierImport(host, disk, store, salt)
    files = UserFiles(host, [*store.all_folders(), host.settings_folder()])
    methods = SettingsMethods(store, salt, files, earlier, System(host.home()), Network())
    return methods, store
