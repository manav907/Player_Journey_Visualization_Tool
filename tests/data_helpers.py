from __future__ import annotations

from pathlib import Path
from typing import Iterable

DATA_ROOT = Path("data/telemetry")
IGNORED_SUFFIXES = (".md", ".zip", ".png", ".jpg", ".jpeg")
IGNORED_DIR_NAMES = {"minimaps", "__pycache__"}


def iter_player_data_files(root: Path = DATA_ROOT) -> Iterable[Path]:
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if path.name.startswith("."):
            continue
        if any(part in IGNORED_DIR_NAMES for part in path.parts):
            continue
        if path.name.lower().endswith(IGNORED_SUFFIXES):
            continue
        yield path


def parse_filename_ids(path: Path) -> tuple[str, str] | None:
    if "_" not in path.name:
        return None

    user_id, match_id = path.name.split("_", 1)
    if not user_id or not match_id:
        return None

    return user_id, match_id
