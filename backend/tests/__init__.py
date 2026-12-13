import sys
from pathlib import Path

# The data library's backend package, from the installed npm package, as an edition copies it beside
# this one.
DATA = Path(__file__).resolve().parents[2] / "node_modules" / "@shelveslabs" / "data" / "backend"
if str(DATA) not in sys.path:
    sys.path.insert(0, str(DATA))
