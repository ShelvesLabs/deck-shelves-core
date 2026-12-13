import ast
import sys
import unittest
from pathlib import Path

PACKAGE = Path(__file__).resolve().parents[1] / "deck_shelves_backend"


def imported_modules(source: str) -> set[str]:
    names = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            names.update(alias.name.split(".")[0] for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names.add(node.module.split(".")[0])
    return names


class StandardLibraryOnly(unittest.TestCase):
    def test_imports_only_the_standard_library(self):
        # The data library's backend package is the one other package an edition embeds.
        allowed = set(sys.stdlib_module_names) | {PACKAGE.name, "shelveslabs_data"}
        for path in sorted(PACKAGE.rglob("*.py")):
            with self.subTest(path=path.relative_to(PACKAGE.parent)):
                foreign = imported_modules(path.read_text(encoding="utf-8")) - allowed
                self.assertEqual(foreign, set())


if __name__ == "__main__":
    unittest.main()
