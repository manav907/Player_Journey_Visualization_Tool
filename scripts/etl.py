from __future__ import annotations

import argparse
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

MAP_CONFIGS = {
    "AmbroseValley": {"imageSize": 1024, "originX": -370, "originZ": -473, "scale": 900},
    "GrandRift": {"imageSize": 1024, "originX": -290, "originZ": -290, "scale": 581},
    "Lockdown": {"imageSize": 1024, "originX": -500, "originZ": -500, "scale": 1000},
}

POSITION_EVENTS = {"Position", "BotPosition"}
EVENT_COLORS = ["#0f766e", "#2563eb", "#be185d", "#d97706", "#64748b", "#7c3aed", "#0891b2"]
PLAYBACK_MS_PER_EVENT = 500
MIN_PLAYBACK_DURATION_MS = 30_000
MAX_PLAYBACK_DURATION_MS = 180_000
ASSUMED_FULL_MATCH_DURATION_MS = 20 * 60 * 1000
ASSUMED_EXTRACTION_COUNTDOWN_MS = 10 * 1000


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Export match Parquet player events to frontend JSON.")
    parser.add_argument("--input", default="data/telemetry", help="Player data folder.")
    parser.add_argument("--output", default="public/data/matches.json", help="Output JSON path.")
    parser.add_argument("--limit-files", type=int, default=0, help="Optional file limit for quick local runs.")
    parser.add_argument(
        "--limit-matches",
        type=int,
        default=0,
        help="Optional match limit for quick local exports. Defaults to all matches.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    input_dir = Path(args.input)
    output_path = Path(args.output)

    try:
        import pyarrow.parquet as pq
    except ImportError as exc:
        raise SystemExit("pyarrow is required. Install it with: python -m pip install -r requirements.txt") from exc

    files = list(iter_player_files(input_dir))
    if args.limit_files > 0:
        files = files[: args.limit_files]

    match_rows: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for file_path in files:
        try:
            table = pq.read_table(file_path)
        except Exception:
            continue

        for row_index, row in enumerate(table.to_pylist()):
            match_id = str(row.get("match_id", ""))
            map_id = str(row.get("map_id", ""))
            user_id = str(row.get("user_id", ""))

            if not match_id or map_id not in MAP_CONFIGS or not user_id:
                continue

            event_name = decode_event(row.get("event"))
            if not event_name:
                continue

            px, py = world_to_pixel(map_id, float(row.get("x") or 0), float(row.get("z") or 0))
            match_rows[match_id].append(
                {
                    "rawTs": to_millis(row.get("ts")),
                    "playerId": user_id,
                    "event": event_name,
                    "x": round(float(row.get("x") or 0), 3),
                    "z": round(float(row.get("z") or 0), 3),
                    "px": round(px, 2),
                    "py": round(py, 2),
                    "mapId": map_id,
                    "sourceFile": file_path.name,
                    "sourceFolder": file_path.parent.name,
                    "rowIndex": row_index,
                }
            )

    matches = build_matches(match_rows)
    if args.limit_matches > 0:
        matches = matches[: args.limit_matches]

    output = {
        "version": 1,
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "matches": matches,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(output, indent=2), encoding="utf-8")
    print(f"Wrote {len(matches)} matches to {output_path}")


def iter_player_files(input_dir: Path) -> list[Path]:
    ignored_parts = {"minimaps", "__pycache__"}
    files = []
    for path in input_dir.rglob("*"):
        if not path.is_file():
            continue
        if any(part in ignored_parts for part in path.parts):
            continue
        if path.name.lower().endswith((".md", ".zip", ".png", ".jpg", ".jpeg")):
            continue
        files.append(path)
    return sorted(files)


def decode_event(value: Any) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value or "")


def to_millis(value: Any) -> int:
    if isinstance(value, datetime):
        return int(value.timestamp() * 1000)
    return int(value or 0)


def world_to_pixel(map_id: str, x: float, z: float) -> tuple[float, float]:
    config = MAP_CONFIGS[map_id]
    u = (x - config["originX"]) / config["scale"]
    v = (z - config["originZ"]) / config["scale"]
    return u * config["imageSize"], (1 - v) * config["imageSize"]


def build_matches(match_rows: dict[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    matches = []

    for index, (match_id, rows) in enumerate(sorted(match_rows.items())):
        if not rows:
            continue

        rows.sort(key=lambda row: (row["rawTs"], row["sourceFolder"], row["sourceFile"], row["rowIndex"]))
        base_ts = rows[0]["rawTs"]
        raw_duration = max(row["rawTs"] for row in rows) - base_ts
        playback_duration = normalized_playback_duration(len(rows))
        map_id = rows[0]["mapId"]
        player_ids = sorted({row["playerId"] for row in rows})
        players = [build_player(player_id, offset) for offset, player_id in enumerate(player_ids)]
        player_count = len([player for player in players if player["type"] == "human"])
        bot_count = len([player for player in players if player["type"] == "bot"])
        source_files = sorted({f"{row['sourceFolder']}/{row['sourceFile']}" for row in rows})
        source_folders = sorted({row["sourceFolder"] for row in rows})
        events = []

        for sequence_index, row in enumerate(rows):
            events.append(
                {
                    "t": normalized_playback_time(sequence_index, len(rows), playback_duration),
                    "rawT": max(0, row["rawTs"] - base_ts),
                    "sequence": sequence_index,
                    "playerId": row["playerId"],
                    "event": row["event"],
                    "x": row["x"],
                    "z": row["z"],
                    "px": row["px"],
                    "py": row["py"],
                }
            )

        matches.append(
            {
                "id": match_id,
                "date": f"Export {index + 1}",
                "mapId": map_id,
                "mapLabel": map_id.replace("Valley", " Valley").replace("Rift", " Rift"),
                "area": map_id.replace("Valley", " Valley").replace("Rift", " Rift"),
                "playerCount": player_count,
                "botCount": bot_count,
                "source": {
                    "fileCount": len(source_files),
                    "folders": source_folders,
                    "files": source_files,
                },
                "durationMs": playback_duration,
                "playback": {
                    "mode": "normalized-sequence",
                    "timeBasis": "normalized-event-order",
                    "coverage": "partial-unknown",
                    "rawDurationMs": raw_duration,
                    "rawTsSpanMs": raw_duration,
                    "durationMs": playback_duration,
                    "presentationDurationMs": playback_duration,
                    "replayDurationMs": playback_duration,
                    "assumedFullMatchDurationMs": ASSUMED_FULL_MATCH_DURATION_MS,
                    "assumedExtractionCountdownMs": ASSUMED_EXTRACTION_COUNTDOWN_MS,
                    "eventCount": len(events),
                    "msPerEvent": PLAYBACK_MS_PER_EVENT,
                    "note": "Playback shows a normalized observed telemetry segment. Raw timestamps are kept for ordering/reference and do not prove full match duration.",
                },
                "bounds": MAP_CONFIGS[map_id],
                "players": players,
                "events": events,
            }
        )

    return matches


def normalized_playback_duration(event_count: int) -> int:
    if event_count <= 1:
        return 0

    duration = (event_count - 1) * PLAYBACK_MS_PER_EVENT
    return max(MIN_PLAYBACK_DURATION_MS, min(MAX_PLAYBACK_DURATION_MS, duration))


def normalized_playback_time(sequence_index: int, event_count: int, duration: int) -> int:
    if event_count <= 1 or duration <= 0:
        return 0

    return round((sequence_index / (event_count - 1)) * duration)


def build_player(player_id: str, offset: int) -> dict[str, str]:
    is_bot = player_id.isdigit()
    return {
        "id": player_id,
        "label": f"Bot {player_id}" if is_bot else player_id[:8],
        "type": "bot" if is_bot else "human",
        "color": EVENT_COLORS[offset % len(EVENT_COLORS)],
    }


if __name__ == "__main__":
    main()
