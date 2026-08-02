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


@dataclass
class EntityDisappearanceResult:
    matches_checked: int = 0
    entities_checked: int = 0
    entities_with_death: int = 0
    matches_with_death: int = 0
    win_events_seen: Counter[str] = field(default_factory=Counter)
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

        for player in match["players"]:
            player_events = events_by_player[str(player["id"])]
            if not player_events:
                continue

            result.entities_checked += 1
            event_names = tuple(sorted({str(event["event"]) for event in player_events}))
            has_death = any(str(event["event"]) in DEATH_EVENTS for event in player_events)
            if has_death:
                result.entities_with_death += 1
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


def main() -> None:
    result = run_entity_disappearance_test()
    matches_with_disappearance = {issue.match_id for issue in result.disappeared_before_match_end}
    matches_with_disappearance_before_last_death = {issue.match_id for issue in result.disappeared_before_last_death}

    print("Entity disappearance test")
    print(f"Matches checked: {result.matches_checked}")
    print(f"Entities checked: {result.entities_checked}")
    print(f"Entities with death marker: {result.entities_with_death}")
    print(f"Matches with at least one death marker: {result.matches_with_death}")
    print(f"Win events seen: {sum(result.win_events_seen.values())}")
    print(f"Entities ending before match end without death: {len(result.disappeared_before_match_end)}")
    print(f"Matches with that issue: {len(matches_with_disappearance)}")
    print(f"Entities ending before last death without death: {len(result.disappeared_before_last_death)}")
    print(f"Matches with that stricter issue: {len(matches_with_disappearance_before_last_death)}")
    print(f"Before match end by type: {dict(result.disappeared_before_match_end_by_type)}")
    print(f"Before match end by map: {dict(result.disappeared_before_match_end_by_map)}")
    print("Examples:")
    for issue in result.disappeared_before_last_death[:10]:
        print(
            f"- {issue.match_id} | {issue.area} | {issue.player_type} {issue.player_id} | "
            f"last={issue.last_event_ms} end={issue.match_end_ms} last_death={issue.last_death_ms} | "
            f"events={', '.join(issue.event_names)}"
        )


if __name__ == "__main__":
    main()
