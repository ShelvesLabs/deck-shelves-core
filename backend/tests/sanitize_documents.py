"""Sanitizes a JSON list of documents read from standard input, for the renderer's tests of the
round trip between the two sides.

    python3 -I backend/tests/sanitize_documents.py < documents.json
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from deck_shelves_backend.sanitizer import sanitize

json.dump([sanitize(document) for document in json.load(sys.stdin)], sys.stdout)
