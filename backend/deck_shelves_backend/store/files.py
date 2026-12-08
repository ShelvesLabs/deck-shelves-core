"""The files of the user's the plugin touches: the JSON files they export and import, only as a
`.json` path under their home, with no symbolic link on the way, inside a store folder or the
Downloads, Desktop or Documents folder; and their images, read for the decoration cards from those
folders and Pictures."""

import base64
import contextlib
import json
import os
import re
import secrets
import time
from collections.abc import Callable, Iterable
from typing import Any

from ..host import Host, no_link
from .records import MAX_SIZE

USER_FOLDERS = ("Downloads", "Desktop", "Documents")
# Where the image picker opens.
IMAGE_FOLDER = "Pictures"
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
# An export's temporary file: the export's name, then a random part, which earlier ones lacked.
EXPORT_TEMPORARY = re.compile(r"(.+\.json)(?:\.[0-9a-f]{8})?\.tmp")


class TooLarge(OSError):
    """A file over the size its method reads."""


def read_at_most(path: str, limit: int) -> bytes:
    """The file's bytes, opened through no symbolic link; raises TooLarge past `limit`."""
    with open(path, "rb", opener=no_link) as file:
        if os.fstat(file.fileno()).st_size > limit:
            raise TooLarge
        data = file.read(limit + 1)
    if len(data) > limit:
        raise TooLarge
    return data


def _under(path: str, folders: Iterable[str]) -> bool:
    reals = (os.path.realpath(folder) for folder in folders)
    return any(path == real or path.startswith(real + os.sep) for real in reals)


def _new_temporary(destination: str, data: bytes) -> str:
    """Writes the data to a new file beside the destination, under a name no file has yet, and
    returns its path."""
    temporary = f"{destination}.{secrets.token_hex(4)}.tmp"
    with open(temporary, "xb", opener=no_link) as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())
    return temporary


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

    def _image_roots(self) -> list[str]:
        return [*self._roots(), os.path.join(self._host.home(), IMAGE_FOLDER)]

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
        ok = resolved.lower().endswith(".json") and _under(resolved, self._roots())
        return resolved if ok else ""

    def _stale(self, path: str, finished: str) -> bool:
        try:
            age = self._clock() - os.path.getmtime(path)
        except OSError:
            return False
        return age >= STALE_EXPORT or (age >= FINISHED_GRACE and os.path.exists(finished))

    def sweep_exports(self, destination: str) -> None:
        """Earlier export temporaries in the destination's folder only."""
        folder = os.path.dirname(destination)
        try:
            names = os.listdir(folder)
        except OSError:
            return
        for name in names:
            found = EXPORT_TEMPORARY.fullmatch(name)
            path = os.path.join(folder, name)
            if found and self._stale(path, os.path.join(folder, found[1])):
                with contextlib.suppress(OSError):
                    os.remove(path)

    def write_text(self, destination: str, content: str) -> bool:
        """Writes through a new temporary next to the file, flushed, synced and renamed."""
        try:
            data = content.encode("utf-8")
            os.makedirs(os.path.dirname(destination), exist_ok=True)
            self.sweep_exports(destination)
            os.replace(_new_temporary(destination, data), destination)
            return True
        except (OSError, UnicodeError) as error:
            self._host.log("error", f"export not written: {type(error).__name__}")
            return False

    def write_json(self, path: Any, content: Any) -> bool:
        destination = self.allowed(path)
        if not destination or not isinstance(content, str) or len(content) > MAX_SIZE:
            return False
        try:
            json.loads(content)
            fits = len(content.encode("utf-8")) <= MAX_SIZE
        except ValueError:
            return False
        return fits and self.write_text(destination, content)

    def read_json(self, path: Any) -> dict[str, Any]:
        source = self.allowed(path)
        if not source or not os.path.exists(source):
            return {"ok": False}
        try:
            return {"ok": True, "content": read_at_most(source, MAX_SIZE).decode("utf-8")}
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
        pictures = os.path.join(home, IMAGE_FOLDER)
        return pictures if os.path.exists(pictures) else home

    def read_image(self, path: Any) -> dict[str, Any]:
        """An image file of the folders the pickers open as a data address, since the client draws
        no path of the disk."""
        source = self._within_home(path)
        mime = IMAGE_TYPES.get(os.path.splitext(source)[1].lower().lstrip("."))
        if not mime or not _under(source, self._image_roots()) or not os.path.isfile(source):
            return {"ok": False}
        try:
            data = base64.b64encode(read_at_most(source, MAX_IMAGE)).decode("ascii")
        except OSError as error:
            self._host.log("error", f"image not read: {type(error).__name__}")
            return {"ok": False}
        return {"ok": True, "dataUrl": f"data:{mime};base64,{data}"}
