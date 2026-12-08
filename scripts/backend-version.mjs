// npm version: the backend's Python package takes the version the package was just given.
import { readFileSync, writeFileSync } from "node:fs";

const init = "backend/deck_shelves_backend/__init__.py";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const text = readFileSync(init, "utf8");
writeFileSync(init, text.replace(/^__version__ = ".*"$/m, `__version__ = "${version}"`));
