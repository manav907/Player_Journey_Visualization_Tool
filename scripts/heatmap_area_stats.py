from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any

DATASET_PATH = Path("public/data/matches.json")
MAP_ALIASES = {
    "ambrosevalley": "AmbroseValley",
    "ambrose valley": "AmbroseValley",
    "grandrift": "GrandRift",
    "grand rift": "GrandRift",
    "lockdown": "Lockdown",
}
MONTH_ORDER = {
    "January": 1,
    "February": 2,
    "March": 3,
    "April": 4,
    "May": 5,
    "June": 6,
    "July": 7,
    "August": 8,
    "September": 9,
    "October": 10,
    "November": 11,
    "December": 12,
}
POSITION_EVENTS = {"Position", "BotPosition"}
HEATMAP_POINT_EVENTS = {
    "Kill",
    "Killed",
    "BotKill",
    "BotKilled",
    "KilledByStorm",
    "Loot",
    "Position",
    "BotPosition",
}
COMBAT_EVENTS = {"Kill", "Killed", "BotKill", "BotKilled"}
KILL_SIGNAL_EVENTS = {"Kill", "BotKill"}
DEATH_SIGNAL_EVENTS = {"Killed", "BotKilled", "KilledByStorm"}
HEATMAP_FILTERS = {
    "Kill",
    "Killed",
    "BotKill",
    "BotKilled",
    "KilledByStorm",
    "Loot",
    "CombatZones",
    "LootToCombat",
    "PlayerSpawns",
    "BotSpawns",
    "AllEntitySpawns",
    "PlayerTravel",
    "BotTravel",
    "AllEntityTravel",
}


@dataclass(frozen=True)
class AreaProbe:
    label: str
    x: float
    y: float
    radius: float


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fetch heatmap-like stats for map-space coordinates and radius.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "Examples:\n"
            "  python scripts/heatmap_area_stats.py --map AmbroseValley --x 512 --y 512 --radius 96\n"
            "  python scripts/heatmap_area_stats.py --map Lockdown --point solar:170,830,120 --json\n"
            "  python scripts/heatmap_area_stats.py --map GrandRift --date-range February_10:February_12 "
            "--filter LootToCombat --point mine-green:470,380,140"
        ),
    )
    parser.add_argument("--dataset", default=str(DATASET_PATH), help="Path to generated matches JSON.")
    parser.add_argument("--map", required=True, dest="map_name", help="Map id or label.")
    parser.add_argument("--x", type=float, help="Map-space X coordinate from the heatmap cursor HUD.")
    parser.add_argument("--y", type=float, help="Map-space Y coordinate from the heatmap cursor HUD.")
    parser.add_argument("--radius", type=float, default=96, help="Map-space radius. Defaults to 96.")
    parser.add_argument(
        "--point",
        action="append",
        default=[],
        help="Probe as label:x,y,r or x,y,r. Can be repeated. Radius is optional when --radius is set.",
    )
    parser.add_argument(
        "--dates",
        default="",
        help="Comma-separated source folders, for example February_10,February_11.",
    )
    parser.add_argument(
        "--date-range",
        default="",
        help="Inclusive source-folder range, for example February_10:February_12.",
    )
    parser.add_argument(
        "--filter",
        default="CombatZones",
        choices=sorted(HEATMAP_FILTERS),
        help="Heatmap layer to count as selected points. Defaults to CombatZones.",
    )
    parser.add_argument("--json", action="store_true", help="Print machine-readable JSON.")
    args = parser.parse_args()

    dataset_path = Path(args.dataset)
    map_id = normalize_map_id(args.map_name)
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    all_matches = data["matches"]
    date_keys = resolve_date_keys(all_matches, args.dates, args.date_range)
    matches = filter_matches(all_matches, map_id, date_keys)
    probes = parse_probes(args.point, args.x, args.y, args.radius)
    if not probes:
        raise SystemExit("Provide either --x and --y, or at least one --point.")

    full_points = [point for match in matches for point in get_heatmap_points(match)]
    selected_full_points = selected_points_for_filter(full_points, args.filter)
    full_summary = summarize_points(full_points)
    results = []

    for probe in probes:
        area_points = filter_points_in_radius(full_points, probe)
        selected_area_points = filter_points_in_radius(selected_full_points, probe)
        area_summary = summarize_points(area_points)
        results.append(
            {
                "label": probe.label,
                "x": probe.x,
                "y": probe.y,
                "radius": probe.radius,
                "selectedFilter": args.filter,
                "selectedPoints": {
                    "area": len(selected_area_points),
                    "fullMap": len(selected_full_points),
                    "share": ratio(len(selected_area_points), len(selected_full_points)),
                },
                "area": area_summary,
                "fullMap": full_summary,
                "sharesOfFullMap": shares_of_full_map(area_summary, full_summary),
                "ratios": ratios(area_summary),
                "eventCounts": dict(sorted(area_summary["eventCounts"].items())),
            }
        )

    output = {
        "dataset": str(dataset_path),
        "map": map_id,
        "dates": sorted(date_keys) if date_keys is not None else "all",
        "matches": len(matches),
        "results": results,
    }

    if args.json:
        print(json.dumps(output, indent=2))
        return

    print_text_report(output)


def normalize_map_id(value: str) -> str:
    key = value.strip().replace("_", " ").lower()
    key = " ".join(key.split())
    map_id = MAP_ALIASES.get(key)
    if not map_id:
        raise SystemExit(f"Unknown map: {value}")
    return map_id


def resolve_date_keys(matches: list[dict[str, Any]], dates: str, date_range: str) -> set[str] | None:
    requested = {date.strip() for date in dates.split(",") if date.strip()}
    if date_range.strip():
        requested.update(expand_date_range(matches, date_range.strip()))
    return requested or None


def expand_date_range(matches: list[dict[str, Any]], value: str) -> set[str]:
    if ":" not in value:
        raise SystemExit("--date-range must use start:end, for example February_10:February_12")

    start, end = (part.strip() for part in value.split(":", 1))
    days = sorted({folder for match in matches for folder in match.get("source", {}).get("folders", [])}, key=date_order)
    if start not in days:
        raise SystemExit(f"Unknown date-range start: {start}")
    if end not in days:
        raise SystemExit(f"Unknown date-range end: {end}")

    start_index = days.index(start)
    end_index = days.index(end)
    if start_index > end_index:
        start_index, end_index = end_index, start_index

    return set(days[start_index : end_index + 1])


def date_order(folder: str) -> tuple[int, int, str]:
    if "_" not in folder:
        return (999, 999, folder)
    month, day_text = folder.split("_", 1)
    try:
        day = int(day_text)
    except ValueError:
        day = 999
    return (MONTH_ORDER.get(month, 999), day, folder)


def filter_matches(matches: list[dict[str, Any]], map_id: str, date_keys: set[str] | None) -> list[dict[str, Any]]:
    filtered = []
    for match in matches:
        if match.get("mapId") != map_id:
            continue
        folders = set(match.get("source", {}).get("folders", []))
        if date_keys is not None and folders and not (folders & date_keys):
            continue
        filtered.append(match)
    return filtered


def parse_probes(raw_points: list[str], x: float | None, y: float | None, radius: float) -> list[AreaProbe]:
    probes = [parse_point(value, radius, index + 1) for index, value in enumerate(raw_points)]
    if x is not None or y is not None:
        if x is None or y is None:
            raise SystemExit("Both --x and --y are required when either is provided.")
        probes.insert(0, AreaProbe("probe", x, y, radius))
    return probes


def parse_point(value: str, default_radius: float, index: int) -> AreaProbe:
    label = f"probe-{index}"
    coordinate_text = value
    if ":" in value:
        label, coordinate_text = value.split(":", 1)
        label = label.strip() or f"probe-{index}"

    parts = [part.strip() for part in coordinate_text.split(",") if part.strip()]
    if len(parts) not in {2, 3}:
        raise SystemExit(f"Invalid --point value: {value}")

    x = float(parts[0])
    y = float(parts[1])
    radius = float(parts[2]) if len(parts) == 3 else default_radius
    return AreaProbe(label, x, y, radius)


def get_heatmap_points(match: dict[str, Any]) -> list[dict[str, Any]]:
    player_types = {str(player["id"]): str(player["type"]) for player in match["players"]}
    points = []
    for event in match["events"]:
        event_name = str(event["event"])
        if not should_include_event(event):
            continue
        player_id = str(event["playerId"])
        points.append(
            {
                "matchId": str(match["id"]),
                "playerId": player_id,
                "playerType": player_types.get(player_id) or ("bot" if player_id.isdigit() else "human"),
                "event": event_name,
                "px": float(event["px"]),
                "py": float(event["py"]),
                "t": int(event["t"]),
                "rawT": int(event.get("rawT") or 0),
                "sequence": int(event.get("sequence") or 0),
            }
        )
    return points


def should_include_event(event: dict[str, Any]) -> bool:
    event_name = str(event["event"])
    if event_name not in HEATMAP_POINT_EVENTS:
        return False
    if event_name in POSITION_EVENTS:
        return True
    return event_name in {"BotKill", "BotKilled"} or not str(event["playerId"]).isdigit()


def events_for_filter(filter_name: str) -> set[str]:
    if filter_name == "CombatZones":
        return set(COMBAT_EVENTS)
    if filter_name == "LootToCombat":
        return {"Loot", *COMBAT_EVENTS}
    if filter_name == "PlayerTravel":
        return {"Position"}
    if filter_name == "PlayerSpawns":
        return {"Position"}
    if filter_name == "BotTravel":
        return {"BotPosition"}
    if filter_name == "BotSpawns":
        return {"BotPosition"}
    if filter_name == "AllEntityTravel":
        return set(POSITION_EVENTS)
    if filter_name == "AllEntitySpawns":
        return set(POSITION_EVENTS)
    return {filter_name}


def selected_points_for_filter(points: list[dict[str, Any]], filter_name: str) -> list[dict[str, Any]]:
    selected_events = events_for_filter(filter_name)
    selected = [point for point in points if point["event"] in selected_events]
    if filter_name not in {"PlayerSpawns", "BotSpawns", "AllEntitySpawns"}:
        return selected

    spawned_player_ids: set[tuple[str, str]] = set()
    spawn_points = []
    for point in sorted(selected, key=lambda item: (item["matchId"], item["sequence"], item["t"])):
        spawn_key = (point["matchId"], point["playerId"])
        if spawn_key in spawned_player_ids:
            continue
        spawned_player_ids.add(spawn_key)
        spawn_points.append(point)

    return spawn_points


def filter_points_in_radius(points: list[dict[str, Any]], probe: AreaProbe) -> list[dict[str, Any]]:
    radius_squared = probe.radius * probe.radius
    return [
        point
        for point in points
        if (point["px"] - probe.x) * (point["px"] - probe.x) + (point["py"] - probe.y) * (point["py"] - probe.y)
        <= radius_squared
    ]


def summarize_points(points: list[dict[str, Any]]) -> dict[str, Any]:
    event_counts = Counter(str(point["event"]) for point in points)
    matches = {point["matchId"] for point in points}
    humans = {(point["matchId"], point["playerId"]) for point in points if point["playerType"] == "human"}
    bots = {(point["matchId"], point["playerId"]) for point in points if point["playerType"] == "bot"}
    human_ids = {point["playerId"] for point in points if point["playerType"] == "human"}
    bot_ids = {point["playerId"] for point in points if point["playerType"] == "bot"}
    death_entities = {
        (point["matchId"], point["playerId"])
        for point in points
        if str(point["event"]) in DEATH_SIGNAL_EVENTS
    }
    samples = len(points)
    travel = event_counts["Position"] + event_counts["BotPosition"]
    events = samples - travel
    combat = sum(event_counts[event] for event in COMBAT_EVENTS)
    kill_signals = sum(event_counts[event] for event in KILL_SIGNAL_EVENTS)
    death_signal_rows = sum(event_counts[event] for event in DEATH_SIGNAL_EVENTS)

    return {
        "samples": samples,
        "events": events,
        "matches": len(matches),
        "observedHumans": len(humans),
        "observedBots": len(bots),
        "uniqueHumanIds": len(human_ids),
        "uniqueBotIds": len(bot_ids),
        "combatSignals": combat,
        "killSignals": kill_signals,
        "deathSignalRows": death_signal_rows,
        "dedupDeathSignalEntities": len(death_entities),
        "stormDeathSignals": event_counts["KilledByStorm"],
        "loot": event_counts["Loot"],
        "travel": travel,
        "playerTravel": event_counts["Position"],
        "botTravel": event_counts["BotPosition"],
        "eventCounts": event_counts,
    }


def shares_of_full_map(area: dict[str, Any], full_map: dict[str, Any]) -> dict[str, float]:
    keys = [
        "samples",
        "events",
        "matches",
        "observedHumans",
        "observedBots",
        "uniqueHumanIds",
        "uniqueBotIds",
        "combatSignals",
        "killSignals",
        "deathSignalRows",
        "dedupDeathSignalEntities",
        "stormDeathSignals",
        "loot",
        "travel",
        "playerTravel",
        "botTravel",
    ]
    return {key: ratio(int(area[key]), int(full_map[key])) for key in keys}


def ratios(summary: dict[str, Any]) -> dict[str, float | None]:
    return {
        "lootToEvents": ratio(summary["loot"], summary["events"]),
        "combatToEvents": ratio(summary["combatSignals"], summary["events"]),
        "killSignalsToCombat": ratio(summary["killSignals"], summary["combatSignals"]),
        "deathSignalsToCombat": ratio(summary["deathSignalRows"], summary["combatSignals"]),
        "lootToCombat": ratio(summary["loot"], summary["combatSignals"]),
        "playerTravelToBotTravel": ratio(summary["playerTravel"], summary["botTravel"]),
    }


def ratio(numerator: int | float, denominator: int | float) -> float | None:
    if denominator == 0:
        return None
    return numerator / denominator


def print_text_report(output: dict[str, Any]) -> None:
    dates = output["dates"] if isinstance(output["dates"], str) else ", ".join(output["dates"])
    print(f"Heatmap area stats")
    print(f"Map: {output['map']}")
    print(f"Dates: {dates}")
    print(f"Matches: {output['matches']}")

    for result in output["results"]:
        print()
        print(f"[{result['label']}] x={result['x']:.1f} y={result['y']:.1f} radius={result['radius']:.1f}")
        selected = result["selectedPoints"]
        print(
            f"Selected {result['selectedFilter']} points: "
            f"{selected['area']} / {selected['fullMap']} ({format_percent(selected['share'])})"
        )
        print_metric_table(result["area"], result["fullMap"], result["sharesOfFullMap"])
        print_ratio_table(result["ratios"])
        print_event_counts(result["eventCounts"])


def print_metric_table(area: dict[str, Any], full_map: dict[str, Any], shares: dict[str, float]) -> None:
    rows = [
        ("Samples", "samples"),
        ("Events", "events"),
        ("Matches", "matches"),
        ("Observed Humans", "observedHumans"),
        ("Observed Bots", "observedBots"),
        ("Unique Human IDs", "uniqueHumanIds"),
        ("Unique Bot IDs", "uniqueBotIds"),
        ("Combat Signals", "combatSignals"),
        ("Kill Signals", "killSignals"),
        ("Death Signal Rows", "deathSignalRows"),
        ("Dedup Death Entities", "dedupDeathSignalEntities"),
        ("Storm Death Signals", "stormDeathSignals"),
        ("Loot", "loot"),
        ("Travel", "travel"),
        ("Player Travel", "playerTravel"),
        ("Bot Travel", "botTravel"),
    ]
    print()
    print(f"{'Metric':<22} {'Area':>8} {'Full':>8} {'Share':>8}")
    print(f"{'-' * 22} {'-' * 8} {'-' * 8} {'-' * 8}")
    for label, key in rows:
        print(f"{label:<22} {area[key]:>8} {full_map[key]:>8} {format_percent(shares[key]):>8}")


def print_ratio_table(values: dict[str, float | None]) -> None:
    labels = {
        "lootToEvents": "Loot / Events",
        "combatToEvents": "Combat / Events",
        "killSignalsToCombat": "Kill Signals / Combat",
        "deathSignalsToCombat": "Death Signals / Combat",
        "lootToCombat": "Loot / Combat",
        "playerTravelToBotTravel": "Player Travel / Bot Travel",
    }
    print()
    print("Ratios")
    for key, label in labels.items():
        print(f"- {label}: {format_ratio(values[key])}")


def print_event_counts(event_counts: dict[str, int]) -> None:
    if not event_counts:
        return
    print()
    print("Area event counts")
    for event, count in event_counts.items():
        print(f"- {event}: {count}")


def format_percent(value: float | None) -> str:
    if value is None:
        return "n/a"
    return f"{value * 100:.1f}%"


def format_ratio(value: float | None) -> str:
    if value is None:
        return "n/a"
    return f"{value:.3f}"


if __name__ == "__main__":
    main()
