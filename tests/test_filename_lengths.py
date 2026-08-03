from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
import unittest

try:
    from tests.data_helpers import iter_player_data_files, match_filename_pattern
except ModuleNotFoundError:
    from data_helpers import iter_player_data_files, match_filename_pattern


@dataclass
class FilenameLengthResult:
    files_checked: int = 0
    filename_length_counts: Counter[int] = field(default_factory=Counter)
    actor_length_counts: Counter[int] = field(default_factory=Counter)
    match_length_counts: Counter[int] = field(default_factory=Counter)
    human_filename_lengths: Counter[int] = field(default_factory=Counter)
    bot_filename_lengths: Counter[int] = field(default_factory=Counter)
    invalid_filenames: list[str] = field(default_factory=list)


def run_filename_length_test(root: Path = Path("data/telemetry")) -> FilenameLengthResult:
    result = FilenameLengthResult()

    for path in iter_player_data_files(root):
        result.files_checked += 1
        matched = match_filename_pattern(path)
        if matched is None:
            result.invalid_filenames.append(str(path))
            continue

        file_type, match = matched
        actor_id = match.group("actor")
        match_id = match.group("match")
        filename_length = len(path.name)

        result.filename_length_counts[filename_length] += 1
        result.actor_length_counts[len(actor_id)] += 1
        result.match_length_counts[len(match_id)] += 1

        if file_type == "human":
            result.human_filename_lengths[filename_length] += 1
        else:
            result.bot_filename_lengths[filename_length] += 1

    return result


class FilenameLengthTest(unittest.TestCase):
    def test_filename_lengths_match_observed_dataset_structure(self) -> None:
        result = run_filename_length_test()
        self.assertEqual([], result.invalid_filenames)
        self.assertEqual(1243, result.files_checked)
        self.assertEqual({82: 782, 50: 461}, dict(result.filename_length_counts))
        self.assertEqual({36: 782, 4: 461}, dict(result.actor_length_counts))
        self.assertEqual({45: 1243}, dict(result.match_length_counts))
        self.assertEqual({82: 782}, dict(result.human_filename_lengths))
        self.assertEqual({50: 461}, dict(result.bot_filename_lengths))


def main() -> None:
    result = run_filename_length_test()
    print("Filename length test")
    print(f"Files checked: {result.files_checked}")
    print(f"Filename lengths: {dict(result.filename_length_counts)}")
    print(f"Actor id lengths: {dict(result.actor_length_counts)}")
    print(f"Match id lengths: {dict(result.match_length_counts)}")
    print(f"Human filename lengths: {dict(result.human_filename_lengths)}")
    print(f"Bot filename lengths: {dict(result.bot_filename_lengths)}")
    print(f"Invalid filenames: {len(result.invalid_filenames)}")

    assert not result.invalid_filenames, result.invalid_filenames[:5]


if __name__ == "__main__":
    main()
