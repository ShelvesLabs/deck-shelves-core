"""The files of the user's the plugin touches: the JSON files they export and import, only as a
`.json` path under their home, with no symbolic link on the way, inside a store folder or the
Downloads, Desktop or Documents folder; and their images, read for the decoration cards."""

import base64
import json
import os
import time
from collections.abc import Callable
from typing import Any

from ..host import Host

USER_FOLDERS = ("Downloads", "Desktop", "Documents")
IMAGE_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
    "bmp": "image/bmp",
}
MAX_IMAGE = 8 * 1024 * 1024
STALE_EXPORT = 600
# A temporary that young may be another export still writing.
FINISHED_GRACE = 30


class UserFiles:
    def __init__(
        self, host: Host, store_folders: list[str], clock: Callable[[], float] = time.time
    ) -> None:
        self._host = host
        self._store_folders = store_folders
        self._clock = clock

    def _home(self) -> str:
        return os.path.realpath(self._host.home())

    def _roots(self) -> list[str]:
        home = self._host.home()
        return [*self._store_folders, *(os.path.join(home, name) for name in USER_FOLDERS)]

    def _within_home(self, path: Any) -> str:
        if not isinstance(path, str):
            return ""
        path = path.strip().strip('"').strip("'")
        path = path.removeprefix("file://")
        if not path:
            return ""
        expanded = os.path.join(self._host.home(), path[2:]) if path.startswith("~/") else path
        resolved = os.path.realpath(expanded)
        if os.path.abspath(expanded) != resolved:
            return ""
        home = self._home()
        return resolved if resolved == home or resolved.startswith(home + os.sep) else ""

    def allowed(self, path: Any) -> str:
        """The resolved path when the user's files may be touched there, else ""."""
        resolved = self._within_home(path)
        if not resolved or not resolved.lower().endswith(".json"):
            return ""
        for root in self._roots():
            real = os.path.realpath(root)
            if resolved == real or resolved.startswith(real + os.sep):
                return resolved
        return ""

    def sweep_exports(self, destination: str) -> None:
        """Earlier export temporaries in the destination's folder only, never this export's own."""
        folder = os.path.dirname(destination)
        try:
            names = os.listdir(folder)
        except OSError:
            return
        for name in names:
            path = os.path.join(folder, name)
            if not name.endswith(".json.tmp") or path == destination + ".tmp":
                continue
            try:
                age = self._clock() - os.path.getmtime(path)
                finished = os.path.exists(path[: -len(".tmp")])
                if age >= STALE_EXPORT or (finished and age >= FINISHED_GRACE):
                    os.remove(path)
            except OSError:
                pass

    def write_text(self, destination: str, content: str) -> bool:
        """Writes through a temporary next to the file, flushed, synced and renamed."""
        temporary = destination + ".tmp"
        try:
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            self.sweep_exports(destination)
            with open(temporary, "w", encoding="utf-8") as file:
                file.write(content)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary, destination)
            return True
        except OSError as error:
            self._host.log("error", f"export not written: {type(error).__name__}")
            return False

    def write_json(self, path: Any, content: Any) -> bool:
        destination = self.allowed(path)
        if not destination or not isinstance(content, str):
            return False
        try:
            json.loads(content)
        except ValueError:
            return False
        return self.write_text(destination, content)

    def read_json(self, path: Any) -> dict[str, Any]:
        source = self.allowed(path)
        if not source or not os.path.exists(source):
            return {"ok": False}
        try:
            with open(source, encoding="utf-8") as file:
                return {"ok": True, "content": file.read()}
        except (OSError, ValueError) as error:
            self._host.log("error", f"import not read: {type(error).__name__}")
            return {"ok": False}

    def default_folder(self) -> str:
        """Downloads, else Desktop, else the home folder."""
        home = self._host.home()
        for candidate in (os.path.join(home, "Downloads"), os.path.join(home, "Desktop"), home):
            if os.path.exists(candidate):
                return candidate
        return home

    def pictures_folder(self) -> str:
        """Pictures, else the home folder."""
        home = self._host.home()
        pictures = os.path.join(home, "Pictures")
        return pictures if os.path.exists(pictures) else home

    def read_image(self, path: Any) -> dict[str, Any]:
        """An image file of the user's home as a data address, since the client draws no path of
        the disk."""
        source = self._within_home(path)
        mime = IMAGE_TYPES.get(os.path.splitext(source)[1].lower().lstrip("."))
        if not source or not mime or not os.path.isfile(source):
            return {"ok": False}
        try:
            if os.path.getsize(source) > MAX_IMAGE:
                return {"ok": False}
            with open(source, "rb") as file:
                data = base64.b64encode(file.read()).decode("ascii")
        except OSError as error:
            self._host.log("error", f"image not read: {type(error).__name__}")
            return {"ok": False}
        return {"ok": True, "dataUrl": f"data:{mime};base64,{data}"}
