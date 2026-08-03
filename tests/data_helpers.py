from __future__ import annotations

from pathlib import Path
import re
from typing import Iterable

DATA_ROOT = Path("data/telemetry")
IGNORED_SUFFIXES = (".md", ".zip", ".png", ".jpg", ".jpeg")
IGNORED_DIR_NAMES = {"minimaps", "__pycache__"}
UUID_PATTERN = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
MATCH_ID_PATTERN = rf"{UUID_PATTERN}\.nakama-0"
HUMAN_FILENAME_PATTERN = re.compile(rf"^(?P<actor>{UUID_PATTERN})_(?P<match>{MATCH_ID_PATTERN})$")
BOT_FILENAME_PATTERN = re.compile(rf"^(?P<actor>\d+)_(?P<match>{MATCH_ID_PATTERN})$")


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


def match_filename_pattern(path: Path) -> tuple[str, re.Match[str]] | None:
    human_match = HUMAN_FILENAME_PATTERN.fullmatch(path.name)
    if human_match is not None:
        return "human", human_match

    bot_match = BOT_FILENAME_PATTERN.fullmatch(path.name)
    if bot_match is not None:
        return "bot", bot_match

    return None
