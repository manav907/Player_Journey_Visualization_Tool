from __future__ import annotations

from collections import Counter, defaultdict
from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Any
import unittest

DATASET_PATH = Path("public/data/matches.json")
DEATH_EVENTS = {"Killed", "BotKilled", "KilledByStorm"}
WIN_EVENTS: set[str] = set()


@dataclass(frozen=True)
class DisappearanceIssue:
    match_id: str
    area: str
    player_id: str
    player_type: str
    last_event_ms: int
    match_end_ms: int
    last_death_ms: int | None
    event_names: tuple[str, ...]


@dataclass(frozen=True)
class DuplicateDeathSignalIssue:
    match_id: str
    player_id: str
    death_events: tuple[tuple[int, int, int, str, float, float], ...]


@dataclass
class EntityDisappearanceResult:
    matches_checked: int = 0
    entities_checked: int = 0
    death_marker_events: int = 0
    entities_with_death: int = 0
    matches_with_death: int = 0
    win_events_seen: Counter[str] = field(default_factory=Counter)
    duplicate_death_signal_entities: list[DuplicateDeathSignalIssue] = field(default_factory=list)
    disappeared_before_match_end: list[DisappearanceIssue] = field(default_factory=list)
    disappeared_before_last_death: list[DisappearanceIssue] = field(default_factory=list)
    disappeared_before_match_end_by_type: Counter[str] = field(default_factory=Counter)
    disappeared_before_match_end_by_map: Counter[str] = field(default_factory=Counter)


def run_entity_disappearance_test(dataset_path: Path = DATASET_PATH) -> EntityDisappearanceResult:
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    result = EntityDisappearanceResult()

    for match in data["matches"]:
        result.matches_checked += 1
        events = match["events"]
        match_end_ms = max(int(match.get("durationMs") or 0), max((int(event["t"]) for event in events), default=0))
        last_death_ms = max((int(event["t"]) for event in events if event["event"] in DEATH_EVENTS), default=None)
        if last_death_ms is not None:
            result.matches_with_death += 1

        events_by_player: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for event in events:
            event_name = str(event["event"])
            if event_name in WIN_EVENTS:
                result.win_events_seen[event_name] += 1
            events_by_player[str(event["playerId"])].append(event)
            if event_name in DEATH_EVENTS:
                result.death_marker_events += 1

        for player in match["players"]:
            player_events = events_by_player[str(player["id"])]
            if not player_events:
                continue

            result.entities_checked += 1
            event_names = tuple(sorted({str(event["event"]) for event in player_events}))
            death_events = [event for event in player_events if str(event["event"]) in DEATH_EVENTS]
            if death_events:
                result.entities_with_death += 1
                if len(death_events) > 1:
                    result.duplicate_death_signal_entities.append(
                        DuplicateDeathSignalIssue(
                            match_id=str(match["id"]),
                            player_id=str(player["id"]),
                            death_events=tuple(summarize_death_event(event) for event in death_events),
                        )
                    )
                continue

            last_event_ms = max(int(event["t"]) for event in player_events)
            if last_event_ms >= match_end_ms:
                continue

            issue = DisappearanceIssue(
                match_id=str(match["id"]),
                area=str(match.get("area") or match.get("mapLabel") or match.get("mapId")),
                player_id=str(player["id"]),
                player_type=str(player["type"]),
                last_event_ms=last_event_ms,
                match_end_ms=match_end_ms,
                last_death_ms=last_death_ms,
                event_names=event_names,
            )
            result.disappeared_before_match_end.append(issue)
            result.disappeared_before_match_end_by_type[issue.player_type] += 1
            result.disappeared_before_match_end_by_map[issue.area] += 1

            if last_death_ms is not None and last_event_ms < last_death_ms:
                result.disappeared_before_last_death.append(issue)

    return result


class EntityDisappearanceTest(unittest.TestCase):
    def test_entities_can_disappear_before_match_end_without_death(self) -> None:
        result = run_entity_disappearance_test()

        self.assertEqual(796, result.matches_checked)
        self.assertEqual(1242, result.entities_checked)
        self.assertEqual(742, result.death_marker_events)
        self.assertEqual(739, result.entities_with_death)
        self.assertEqual(473, result.matches_with_death)
        self.assertEqual(0, sum(result.win_events_seen.values()))
        self.assertEqual(141, len(result.disappeared_before_match_end))
        self.assertEqual(59, len(result.disappeared_before_last_death))
        self.assertEqual(Counter({"bot": 131, "human": 10}), result.disappeared_before_match_end_by_type)
        self.assertEqual(
            Counter({"Ambrose Valley": 79, "Lockdown": 35, "Grand Rift": 27}),
            result.disappeared_before_match_end_by_map,
        )

    def test_some_entities_emit_duplicate_death_signals(self) -> None:
        result = run_entity_disappearance_test()

        self.assertEqual(3, len(result.duplicate_death_signal_entities))
        self.assertEqual(
            [
                DuplicateDeathSignalIssue(
                    match_id="0954f788-ba35-4227-b6d4-a1172dd87d71.nakama-0",
                    player_id="688cb2e4-2215-4b3b-9af1-a6ee71d17636",
                    death_events=(
                        (6, 25714, 32, "BotKilled", -84.45, 89.349),
                        (7, 30000, 32, "BotKilled", -84.45, 89.349),
                    ),
                ),
                DuplicateDeathSignalIssue(
                    match_id="ac049b28-8116-4ff1-9e60-4be0537b8cc9.nakama-0",
                    player_id="cfa03e9f-81f6-41ef-a0fa-30c7e830f4ed",
                    death_events=(
                        (344, 172000, 331, "BotKilled", 71.347, 4.762),
                        (345, 172500, 331, "BotKilled", 71.347, 4.762),
                    ),
                ),
                DuplicateDeathSignalIssue(
                    match_id="fc797a67-e443-4f70-8813-5d2f30317e79.nakama-0",
                    player_id="db454a35-d216-4379-b140-2931160c7d8a",
                    death_events=(
                        (303, 134005, 181, "BotKilled", 43.646, 220.367),
                        (305, 134889, 181, "BotKilled", 43.646, 220.367),
                    ),
                ),
            ],
            result.duplicate_death_signal_entities,
        )


def summarize_death_event(event: dict[str, Any]) -> tuple[int, int, int, str, float, float]:
    return (
        int(event["sequence"]),
        int(event["t"]),
        int(event["rawT"]),
        str(event["event"]),
        float(event["x"]),
        float(event["z"]),
    )


def main() -> None:
    result = run_entity_disappearance_test()
    matches_with_disappearance = {issue.match_id for issue in result.disappeared_before_match_end}
    matches_with_disappearance_before_last_death = {issue.match_id for issue in result.disappeared_before_last_death}

    print("Entity disappearance test")
    print(f"Matches checked: {result.matches_checked}")
    print(f"Entities checked: {result.entities_checked}")
    print(f"Death marker events: {result.death_marker_events}")
    print(f"Entities with death marker: {result.entities_with_death}")
    print(f"Matches with at least one death marker: {result.matches_with_death}")
    print(f"Win events seen: {sum(result.win_events_seen.values())}")
    print(f"Entities with duplicate death signals: {len(result.duplicate_death_signal_entities)}")
    print(
        "Duplicate death signal rows: "
        f"{sum(len(issue.death_events) for issue in result.duplicate_death_signal_entities)}"
    )
    print(f"Entities ending before match end without death: {len(result.disappeared_before_match_end)}")
    print(f"Matches with that issue: {len(matches_with_disappearance)}")
    print(f"Entities ending before last death without death: {len(result.disappeared_before_last_death)}")
    print(f"Matches with that stricter issue: {len(matches_with_disappearance_before_last_death)}")
    print(f"Before match end by type: {dict(result.disappeared_before_match_end_by_type)}")
    print(f"Before match end by map: {dict(result.disappeared_before_match_end_by_map)}")
    print("Duplicate death signal examples:")
    for issue in result.duplicate_death_signal_entities:
        event_text = ", ".join(
            f"seq={sequence} event={event_name} t={time_ms} rawT={raw_time} x={x} z={z}"
            for sequence, time_ms, raw_time, event_name, x, z in issue.death_events
        )
        print(f"- {issue.match_id} | player={issue.player_id} | {event_text}")
    print("Examples:")
    for issue in result.disappeared_before_last_death[:10]:
        print(
            f"- {issue.match_id} | {issue.area} | {issue.player_type} {issue.player_id} | "
            f"last={issue.last_event_ms} end={issue.match_end_ms} last_death={issue.last_death_ms} | "
            f"events={', '.join(issue.event_names)}"
        )


if __name__ == "__main__":
    main()
