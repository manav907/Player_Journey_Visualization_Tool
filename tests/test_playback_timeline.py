from __future__ import annotations

import json
import unittest
from pathlib import Path

TARGET_SOURCE_FILE = (
    "February_10/"
    "0b260629-9386-49d6-a66b-91ccbd3a4abc_3002eeae-28b4-40ca-8089-2ce1ec603642.nakama-0"
)


class PlaybackTimelineTest(unittest.TestCase):
    def test_generated_matches_use_normalized_playback(self) -> None:
        data = json.loads(Path("public/data/matches.json").read_text(encoding="utf-8"))
        matches = data["matches"]

        self.assertEqual(796, len(matches))
        self.assertTrue(all(match["playback"]["mode"] == "normalized-sequence" for match in matches))
        self.assertTrue(all(match["durationMs"] >= match["playback"]["rawDurationMs"] for match in matches))

    def test_flagged_file_gets_readable_playback_duration(self) -> None:
        data = json.loads(Path("public/data/matches.json").read_text(encoding="utf-8"))
        match = next(
            match
            for match in data["matches"]
            if TARGET_SOURCE_FILE in match["source"]["files"]
        )

        self.assertEqual("3002eeae-28b4-40ca-8089-2ce1ec603642.nakama-0", match["id"])
        self.assertEqual(147, len(match["events"]))
        self.assertEqual(599, match["playback"]["rawDurationMs"])
        self.assertEqual(73_000, match["durationMs"])
        self.assertEqual(0, match["events"][0]["t"])
        self.assertEqual(73_000, match["events"][-1]["t"])
        self.assertEqual(0, match["events"][0]["rawT"])
        self.assertEqual(599, match["events"][-1]["rawT"])


if __name__ == "__main__":
    unittest.main()
