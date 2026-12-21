import inspect
import unittest

from deck_shelves_backend.methods import RENDERER_METHODS, SettingsMethods

KINDS = {"read", "write", "erase", "files", "network"}


def public_methods() -> set[str]:
    found = inspect.getmembers(SettingsMethods, inspect.iscoroutinefunction)
    return {name for name, _ in found if not name.startswith("_")}


class RendererMethodsCase(unittest.TestCase):
    def test_every_public_method_is_listed_with_its_kind(self):
        self.assertEqual(set(RENDERER_METHODS), public_methods())

    def test_each_kind_is_a_known_one(self):
        self.assertLessEqual(set(RENDERER_METHODS.values()), KINDS)

    def test_a_private_helper_is_never_listed(self):
        self.assertFalse([name for name in RENDERER_METHODS if name.startswith("_")])


if __name__ == "__main__":
    unittest.main()
