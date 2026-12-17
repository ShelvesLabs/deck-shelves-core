import asyncio
import tempfile
import unittest

import deck_shelves_backend
from deck_shelves_backend.methods import SettingsMethods
from deck_shelves_backend.system import System

RELEASE = 'NAME="SteamOS"\nID=steamos\nID_LIKE=arch\nVERSION_ID=3.7.13\n'
FILES = {
    "/etc/os-release": RELEASE,
    "/sys/devices/virtual/dmi/id/product_name": "Galileo",
    "/sys/devices/virtual/dmi/id/sys_vendor": "Valve",
    "/sys/devices/virtual/dmi/id/board_name": "Galileo",
    "/proc/cpuinfo": "processor\t: 0\nmodel name\t: AMD Custom APU 0932\n",
    "/proc/meminfo": "MemTotal:       15936624 kB\nMemFree: 1 kB\n",
    "/sys/class/drm/card0/device/label": None,
    "/sys/class/drm/card1/device/label": "AMD Custom GPU 0932",
}


class SystemCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def machine(self, files, system="Linux", folders=None):
        return System(
            self.tmp.name,
            read=lambda path: files.get(path),
            system=lambda: system,
            listing=lambda path: (folders or {}).get(path, []),
        )

    def test_names_the_system_from_the_release_file(self):
        info = self.machine(FILES).system_info()
        self.assertEqual(info["name"], "SteamOS")
        self.assertEqual(info["version"], "3.7.13")
        self.assertEqual(info["distroId"], "steamos")
        self.assertTrue(info["isSteamOS"])

    def test_names_another_linux_and_the_others_by_their_system(self):
        other = self.machine({"/etc/os-release": "ID=fedora\nVERSION_ID=41\n"}).system_info()
        self.assertEqual(
            (other["name"], other["version"], other["isSteamOS"]), ("Linux", "41", False)
        )
        self.assertEqual(self.machine({}, "Darwin").system_info()["name"], "macOS")
        self.assertEqual(self.machine({}, "Windows").system_info()["name"], "Windows")

    def test_reads_the_hardware_and_names_the_deck_models(self):
        hw = self.machine(FILES).hardware_info()
        self.assertEqual(hw["model"], "Steam Deck (OLED)")
        self.assertEqual(hw["cpu"], "AMD Custom APU 0932")
        self.assertEqual(hw["memTotalBytes"], 15936624 * 1024)
        self.assertEqual(hw["gpu"], "AMD Custom GPU 0932")
        self.assertGreater(hw["diskTotalBytes"], 0)
        self.assertIsInstance(hw["externalDisks"], list)

    def test_counts_the_gpu_part_into_the_memory_a_deck_has(self):
        blocks = {f"memory{i}": "1" for i in range(96)} | {"memory96": "0"}
        files = {
            **FILES,
            "/sys/devices/system/memory/block_size_bytes": "8000000",
            "/sys/class/drm/card1/device/mem_info_vram_total": str(4 * 1024**3),
            **{f"/sys/devices/system/memory/{n}/online": v for n, v in blocks.items()},
        }
        folders = {"/sys/devices/system/memory": [*blocks, "power", "uevent"]}
        hw = self.machine(files, folders=folders).hardware_info()
        self.assertEqual(hw["memInstalledBytes"], 16 * 1024**3)
        self.assertEqual(hw["memGpuBytes"], 4 * 1024**3)
        other = {**files, "/sys/devices/virtual/dmi/id/product_name": "Desktop"}
        self.assertIsNone(self.machine(other, folders=folders).hardware_info()["memInstalledBytes"])
        self.assertIsNone(self.machine(FILES).hardware_info()["memGpuBytes"])

    def test_keeps_another_vendors_product_name(self):
        files = {**FILES, "/sys/devices/virtual/dmi/id/sys_vendor": "Other"}
        self.assertEqual(self.machine(files).hardware_info()["model"], "Galileo")

    def test_answers_nulls_for_what_it_cannot_read(self):
        hw = System("/nowhere/at/all", read=lambda path: None).hardware_info()
        self.assertIsNone(hw["model"])
        self.assertIsNone(hw["gpu"])
        self.assertIsNone(hw["diskTotalBytes"])
        self.assertEqual(hw["supported"], True)

    def test_methods_answer_unsupported_without_the_system(self):
        methods = SettingsMethods(store=None, system=None)  # type: ignore[arg-type]
        self.assertEqual(asyncio.run(methods.system_info()), {"supported": False})
        with_system = SettingsMethods(store=None, system=self.machine(FILES))  # type: ignore[arg-type]
        self.assertEqual(asyncio.run(with_system.system_info())["name"], "SteamOS")

    def test_tells_the_core_version_the_package_states(self):
        methods = SettingsMethods(store=None)  # type: ignore[arg-type]
        self.assertEqual(asyncio.run(methods.core_version()), deck_shelves_backend.__version__)


if __name__ == "__main__":
    unittest.main()
