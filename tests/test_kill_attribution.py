from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
import json
from pathlib import Path
import unittest

import pyarrow.parquet as pq

try:
    from tests.data_helpers import iter_player_data_files
except ModuleNotFoundError:
    from data_helpers import iter_player_data_files

DATASET_PATH = Path("public/data/matches.json")
RAW_DATA_ROOT = Path("data/telemetry")
FF_MATCH_ID = "ff73c97b-3b34-4836-a8a1-47b2f94dd77c.nakama-0"
C4_MATCH_ID = "c4a250c9-6c7c-417d-ad23-3a2683b7dd96.nakama-0"
ATTRIBUTION_KEYS = {
    "attackerId",
    "attacker_id",
    "botId",
    "bot_id",
    "killerId",
    "killer_id",
    "targetId",
    "target_id",
    "victimId",
    "victim_id",
}


@dataclass
class KillAttributionResult:
    raw_files_checked: int = 0
    raw_files_with_attribution_columns: list[str] = field(default_factory=list)
    generated_matches_checked: int = 0
    generated_events_checked: int = 0
    generated_events_with_attribution_keys: int = 0
    generated_event_keys: set[str] = field(default_factory=set)


@dataclass(frozen=True)
class KillKilledPairingIssue:
    match_id: str
    kill_keys: Counter[tuple[object, ...]]
    killed_keys: Counter[tuple[object, ...]]


@dataclass
class KillKilledPairingResult:
    matches_checked: int = 0
    matches_with_kill_or_killed: int = 0
    kill_events: int = 0
    killed_events: int = 0
    raw_player_time_mismatches: list[KillKilledPairingIssue] = field(default_factory=list)
    raw_player_time_position_mismatches: list[KillKilledPairingIssue] = field(default_factory=list)
    playback_player_time_mismatches: list[KillKilledPairingIssue] = field(default_factory=list)
    last_received_events_by_match: dict[str, tuple[tuple[object, ...], ...]] = field(default_factory=dict)


def run_kill_attribution_test(
    dataset_path: Path = DATASET_PATH,
    raw_data_root: Path = RAW_DATA_ROOT,
) -> KillAttributionResult:
    result = KillAttributionResult()

    for path in iter_player_data_files(raw_data_root):
        result.raw_files_checked += 1
        schema_names = set(pq.read_schema(path).names)
        if schema_names & ATTRIBUTION_KEYS:
            result.raw_files_with_attribution_columns.append(str(path))

    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    result.generated_matches_checked = len(data["matches"])
    for match in data["matches"]:
        for event in match["events"]:
            result.generated_events_checked += 1
            result.generated_event_keys.update(event.keys())
            if set(event.keys()) & ATTRIBUTION_KEYS:
                result.generated_events_with_attribution_keys += 1

    return result


def run_kill_killed_pairing_test(dataset_path: Path = DATASET_PATH) -> KillKilledPairingResult:
    result = KillKilledPairingResult()
    data = json.loads(dataset_path.read_text(encoding="utf-8"))
    result.matches_checked = len(data["matches"])

    for match in data["matches"]:
        kills = [event for event in match["events"] if event["event"] == "Kill"]
        killed = [event for event in match["events"] if event["event"] == "Killed"]
        if not kills and not killed:
            continue

        result.matches_with_kill_or_killed += 1
        result.kill_events += len(kills)
        result.killed_events += len(killed)
        result.last_received_events_by_match[str(match["id"])] = tuple(
            summarize_event(event) for event in match["events"][-3:]
        )

        raw_player_time_kills = counter_for(kills, ("playerId", "rawT"))
        raw_player_time_killed = counter_for(killed, ("playerId", "rawT"))
        if raw_player_time_kills != raw_player_time_killed:
            result.raw_player_time_mismatches.append(
                KillKilledPairingIssue(str(match["id"]), raw_player_time_kills, raw_player_time_killed)
            )

        raw_player_time_position_kills = counter_for(kills, ("playerId", "rawT", "x", "z"))
        raw_player_time_position_killed = counter_for(killed, ("playerId", "rawT", "x", "z"))
        if raw_player_time_position_kills != raw_player_time_position_killed:
            result.raw_player_time_position_mismatches.append(
                KillKilledPairingIssue(
                    str(match["id"]),
                    raw_player_time_position_kills,
                    raw_player_time_position_killed,
                )
            )

        playback_player_time_kills = counter_for(kills, ("playerId", "t"))
        playback_player_time_killed = counter_for(killed, ("playerId", "t"))
        if playback_player_time_kills != playback_player_time_killed:
            result.playback_player_time_mismatches.append(
                KillKilledPairingIssue(str(match["id"]), playback_player_time_kills, playback_player_time_killed)
            )

    return result


class KillAttributionTest(unittest.TestCase):
    def test_raw_and_generated_events_do_not_have_killer_or_victim_ids(self) -> None:
        result = run_kill_attribution_test()

        self.assertEqual(1243, result.raw_files_checked)
        self.assertEqual([], result.raw_files_with_attribution_columns)
        self.assertEqual(796, result.generated_matches_checked)
        self.assertEqual(89104, result.generated_events_checked)
        self.assertEqual(0, result.generated_events_with_attribution_keys)
        self.assertFalse(result.generated_event_keys & ATTRIBUTION_KEYS)

    def test_ff73_match_does_not_link_bot_kills_to_specific_targets(self) -> None:
        match = load_match(FF_MATCH_ID)
        counts = Counter(event["event"] for event in match["events"])

        self.assertEqual(15, len(match["source"]["files"]))
        self.assertEqual(1, match["playerCount"])
        self.assertEqual(14, match["botCount"])
        self.assertEqual(0, counts["Kill"])
        self.assertEqual(0, counts["Killed"])
        self.assertEqual(7, counts["BotKill"])
        self.assertEqual(10, counts["BotKilled"])
        self.assertTrue(
            all(not (set(event.keys()) & ATTRIBUTION_KEYS) for event in match["events"] if event["event"] == "BotKill")
        )

    def test_c4_match_has_same_player_kill_and_killed_rows_without_attribution(self) -> None:
        match = load_match(C4_MATCH_ID)
        counts = Counter(event["event"] for event in match["events"])
        kill = next(event for event in match["events"] if event["event"] == "Kill")
        killed = next(event for event in match["events"] if event["event"] == "Killed")

        self.assertEqual(1, len(match["source"]["files"]))
        self.assertEqual(1, len(match["players"]))
        self.assertEqual(1, counts["Kill"])
        self.assertEqual(1, counts["Killed"])
        self.assertEqual("00f02e70-ec72-4411-9078-0d98939caa62", kill["playerId"])
        self.assertEqual(kill["playerId"], killed["playerId"])
        self.assertEqual(kill["rawT"], killed["rawT"])
        self.assertEqual(kill["x"], killed["x"])
        self.assertEqual(kill["z"], killed["z"])
        self.assertFalse(set(kill.keys()) & ATTRIBUTION_KEYS)
        self.assertFalse(set(killed.keys()) & ATTRIBUTION_KEYS)

    def test_human_kill_and_killed_rows_share_player_and_raw_timestamp(self) -> None:
        result = run_kill_killed_pairing_test()

        self.assertEqual(796, result.matches_checked)
        self.assertEqual(3, result.matches_with_kill_or_killed)
        self.assertEqual(3, result.kill_events)
        self.assertEqual(3, result.killed_events)
        self.assertEqual([], result.raw_player_time_mismatches)
        self.assertEqual([], result.raw_player_time_position_mismatches)
        self.assertEqual(3, len(result.playback_player_time_mismatches))
        self.assertEqual(
            {
                "042774ea-d909-40a4-9d02-ac3be13529ec.nakama-0": (
                    (97, "Kill", "b2365f20-2a38-4094-b8bb-da6ee9996b39", 48500, 546, -69.369, 21.968),
                    (98, "Killed", "b2365f20-2a38-4094-b8bb-da6ee9996b39", 49000, 546, -69.369, 21.968),
                    (99, "Position", "b2365f20-2a38-4094-b8bb-da6ee9996b39", 49500, 548, -69.369, 21.968),
                ),
                "711c9a67-dd8c-4070-90e4-c606b89c007d.nakama-0": (
                    (86, "Kill", "7778267b-cdff-45c5-9616-4f3b07af9758", 43000, 431, -51.423, 78.902),
                    (87, "Killed", "7778267b-cdff-45c5-9616-4f3b07af9758", 43500, 431, -51.423, 78.902),
                    (88, "Position", "7778267b-cdff-45c5-9616-4f3b07af9758", 44000, 432, -51.423, 78.902),
                ),
                "c4a250c9-6c7c-417d-ad23-3a2683b7dd96.nakama-0": (
                    (140, "Position", "00f02e70-ec72-4411-9078-0d98939caa62", 70000, 634, 18.862, 102.205),
                    (141, "Kill", "00f02e70-ec72-4411-9078-0d98939caa62", 70500, 639, 15.364, 103.864),
                    (142, "Killed", "00f02e70-ec72-4411-9078-0d98939caa62", 71000, 639, 15.364, 103.864),
                ),
            },
            result.last_received_events_by_match,
        )


def load_match(match_id: str) -> dict:
    data = json.loads(DATASET_PATH.read_text(encoding="utf-8"))
    return next(match for match in data["matches"] if match["id"] == match_id)


def counter_for(events: list[dict], fields: tuple[str, ...]) -> Counter[tuple[object, ...]]:
    return Counter(tuple(event.get(field) for field in fields) for event in events)


def summarize_event(event: dict) -> tuple[object, ...]:
    return (
        event.get("sequence"),
        event.get("event"),
        event.get("playerId"),
        event.get("t"),
        event.get("rawT"),
        event.get("x"),
        event.get("z"),
    )


def main() -> None:
    result = run_kill_attribution_test()
    pairing_result = run_kill_killed_pairing_test()
    ff_match = load_match(FF_MATCH_ID)
    c4_match = load_match(C4_MATCH_ID)
    ff_counts = Counter(event["event"] for event in ff_match["events"])
    c4_counts = Counter(event["event"] for event in c4_match["events"])
    c4_kill = next(event for event in c4_match["events"] if event["event"] == "Kill")
    c4_killed = next(event for event in c4_match["events"] if event["event"] == "Killed")

    print("Kill attribution support test")
    print(f"Raw files checked: {result.raw_files_checked}")
    print(f"Raw files with attribution columns: {len(result.raw_files_with_attribution_columns)}")
    print(f"Generated matches checked: {result.generated_matches_checked}")
    print(f"Generated events checked: {result.generated_events_checked}")
    print(f"Generated events with attribution keys: {result.generated_events_with_attribution_keys}")
    print(f"Generated event keys: {sorted(result.generated_event_keys)}")
    print("")
    print(f"{FF_MATCH_ID}:")
    print(f"  source files: {len(ff_match['source']['files'])}")
    print(f"  players: {len(ff_match['players'])} ({ff_match['playerCount']} humans, {ff_match['botCount']} bots)")
    print(f"  Kill/Killed: {ff_counts['Kill']}/{ff_counts['Killed']}")
    print(f"  BotKill/BotKilled: {ff_counts['BotKill']}/{ff_counts['BotKilled']}")
    print("")
    print(f"{C4_MATCH_ID}:")
    print(f"  source files: {len(c4_match['source']['files'])}")
    print(f"  players: {len(c4_match['players'])} ({c4_match['playerCount']} humans, {c4_match['botCount']} bots)")
    print(f"  Kill/Killed: {c4_counts['Kill']}/{c4_counts['Killed']}")
    print(
        "  Kill and Killed same player/rawT/position: "
        f"{c4_kill['playerId'] == c4_killed['playerId'] and c4_kill['rawT'] == c4_killed['rawT'] and c4_kill['x'] == c4_killed['x'] and c4_kill['z'] == c4_killed['z']}"
    )
    print("")
    print("Kill/Killed same-player source-time test")
    print(f"Matches checked: {pairing_result.matches_checked}")
    print(f"Matches with Kill or Killed: {pairing_result.matches_with_kill_or_killed}")
    print(f"Kill/Killed events: {pairing_result.kill_events}/{pairing_result.killed_events}")
    print(f"Raw player/time mismatches: {len(pairing_result.raw_player_time_mismatches)}")
    print(f"Raw player/time/position mismatches: {len(pairing_result.raw_player_time_position_mismatches)}")
    print(f"Playback player/time mismatches: {len(pairing_result.playback_player_time_mismatches)}")
    print("")
    print("Last 3 received generated events for matches with Kill/Killed:")
    for match_id, events in pairing_result.last_received_events_by_match.items():
        print(f"{match_id}:")
        for sequence, event_name, player_id, t, raw_t, x, z in events:
            print(f"  seq={sequence} event={event_name} player={player_id} t={t} rawT={raw_t} x={x} z={z}")


if __name__ == "__main__":
    main()
