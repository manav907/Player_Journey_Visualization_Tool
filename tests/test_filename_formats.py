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
class FilenameFormatResult:
    files_checked: int = 0
    files_by_type: Counter[str] = field(default_factory=Counter)
    invalid_filenames: list[str] = field(default_factory=list)


def run_filename_format_test(root: Path = Path("data/telemetry")) -> FilenameFormatResult:
    result = FilenameFormatResult()

    for path in iter_player_data_files(root):
        result.files_checked += 1
        matched = match_filename_pattern(path)
        if matched is None:
            result.invalid_filenames.append(str(path))
            continue

        file_type, _match = matched
        result.files_by_type[file_type] += 1

    return result


class FilenameFormatTest(unittest.TestCase):
    def test_filenames_follow_known_human_or_bot_patterns(self) -> None:
        result = run_filename_format_test()
        self.assertEqual([], result.invalid_filenames)
        self.assertEqual(1243, result.files_checked)
        self.assertEqual(782, result.files_by_type["human"])
        self.assertEqual(461, result.files_by_type["bot"])


def main() -> None:
    result = run_filename_format_test()
    print("Filename format test")
    print(f"Files checked: {result.files_checked}")
    print(f"Human-format filenames: {result.files_by_type['human']}")
    print(f"Bot-format filenames: {result.files_by_type['bot']}")
    print(f"Invalid filenames: {len(result.invalid_filenames)}")

    assert not result.invalid_filenames, result.invalid_filenames[:5]


if __name__ == "__main__":
    main()
