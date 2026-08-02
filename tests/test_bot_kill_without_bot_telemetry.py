from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Any
import unittest

DATASET_PATH = Path("public/data/matches.json")
TARGET_ID_KEYS = {"targetId", "target_id", "victimId", "victim_id", "botId", "bot_id"}


@dataclass(frozen=True)
class BotKillTelemetryIssue:
    match_id: str
    area: str
    bot_kill_events: int
    bot_players: int
    bot_position_events: int
    bot_killed_events: int
    bot_kill_actor_ids: tuple[str, ...]


@dataclass
class BotKillTelemetryResult:
    matches_checked: int = 0
    matches_with_bot_kill: int = 0
    bot_kill_events: int = 0
    bot_kill_events_with_target_id: int = 0
    bot_kill_actor_types: Counter[str] = field(default_factory=Counter)
    matches_with_bot_kill_without_bot_telemetry: list[BotKillTelemetryIssue] = field(default_factory=list)
    bot_kill_events_without_bot_telemetry: int = 0
    matches_without_bot_telemetry_by_map: Counter[str] = field(default_factory=Counter)
    events_without_bot_telemetry_by_map: Counter[str] = field(default_factory=Counter)


def run_bot_kill_telemetry_test(dataset_path: Path = DATASET_PATH) -> BotKillTelemetryResult:
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    result = BotKillTelemetryResult()

    for match in data["matches"]:
        result.matches_checked += 1
        players = {str(player["id"]): player for player in match["players"]}
        bot_kill_events = [event for event in match["events"] if event["event"] == "BotKill"]
        if not bot_kill_events:
            continue

        result.matches_with_bot_kill += 1
        result.bot_kill_events += len(bot_kill_events)
        bot_players = [player for player in match["players"] if player["type"] == "bot"]
        bot_position_events = [event for event in match["events"] if event["event"] == "BotPosition"]
        bot_killed_events = [event for event in match["events"] if event["event"] == "BotKilled"]

        for event in bot_kill_events:
            actor = players.get(str(event["playerId"]))
            result.bot_kill_actor_types[str(actor["type"]) if actor else "missing"] += 1
            if any(key in event for key in TARGET_ID_KEYS):
                result.bot_kill_events_with_target_id += 1

        if bot_players or bot_position_events:
            continue

        area = str(match.get("area") or match.get("mapLabel") or match.get("mapId"))
        issue = BotKillTelemetryIssue(
            match_id=str(match["id"]),
            area=area,
            bot_kill_events=len(bot_kill_events),
            bot_players=len(bot_players),
            bot_position_events=len(bot_position_events),
            bot_killed_events=len(bot_killed_events),
            bot_kill_actor_ids=tuple(sorted({str(event["playerId"]) for event in bot_kill_events})),
        )
        result.matches_with_bot_kill_without_bot_telemetry.append(issue)
        result.bot_kill_events_without_bot_telemetry += len(bot_kill_events)
        result.matches_without_bot_telemetry_by_map[area] += 1
        result.events_without_bot_telemetry_by_map[area] += len(bot_kill_events)

    return result


class BotKillTelemetryTest(unittest.TestCase):
    def test_bot_kills_can_exist_without_bot_journey_telemetry(self) -> None:
        result = run_bot_kill_telemetry_test()

        self.assertEqual(796, result.matches_checked)
        self.assertEqual(605, result.matches_with_bot_kill)
        self.assertEqual(2415, result.bot_kill_events)
        self.assertEqual(0, result.bot_kill_events_with_target_id)
        self.assertEqual(Counter({"human": 2232, "bot": 183}), result.bot_kill_actor_types)
        self.assertEqual(556, len(result.matches_with_bot_kill_without_bot_telemetry))
        self.assertEqual(2119, result.bot_kill_events_without_bot_telemetry)
        self.assertEqual(
            Counter({"Ambrose Valley": 408, "Lockdown": 111, "Grand Rift": 37}),
            result.matches_without_bot_telemetry_by_map,
        )
        self.assertEqual(
            Counter({"Ambrose Valley": 1573, "Lockdown": 373, "Grand Rift": 173}),
            result.events_without_bot_telemetry_by_map,
        )


def main() -> None:
    result = run_bot_kill_telemetry_test()
    print("BotKill without bot telemetry test")
    print(f"Matches checked: {result.matches_checked}")
    print(f"Matches with BotKill: {result.matches_with_bot_kill}")
    print(f"BotKill events: {result.bot_kill_events}")
    print(f"BotKill events with target bot id: {result.bot_kill_events_with_target_id}")
    print(f"BotKill actor types: {dict(result.bot_kill_actor_types)}")
    print(
        "Matches with BotKill and no bot players/BotPosition events: "
        f"{len(result.matches_with_bot_kill_without_bot_telemetry)}"
    )
    print(f"BotKill events in those matches: {result.bot_kill_events_without_bot_telemetry}")
    print(f"Matches by map: {dict(result.matches_without_bot_telemetry_by_map)}")
    print(f"Events by map: {dict(result.events_without_bot_telemetry_by_map)}")
    print("Examples:")
    for issue in result.matches_with_bot_kill_without_bot_telemetry[:10]:
        print(
            f"- {issue.match_id} | {issue.area} | BotKill={issue.bot_kill_events} | "
            f"botPlayers={issue.bot_players} botPositions={issue.bot_position_events} "
            f"botKilled={issue.bot_killed_events} | actors={', '.join(issue.bot_kill_actor_ids)}"
        )


if __name__ == "__main__":
    main()
