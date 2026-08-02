from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
import unittest

import pyarrow.parquet as pq

try:
    from tests.data_helpers import iter_player_data_files, parse_filename_ids
except ModuleNotFoundError:
    from data_helpers import iter_player_data_files, parse_filename_ids


@dataclass
class FilenameIdResult:
    files_checked: int = 0
    rows_checked: int = 0
    invalid_filenames: list[str] = field(default_factory=list)
    unreadable_files: list[str] = field(default_factory=list)
    mismatched_files: list[str] = field(default_factory=list)
    internally_inconsistent_files: list[str] = field(default_factory=list)


def run_filename_id_test(root: Path = Path("data/telemetry")) -> FilenameIdResult:
    result = FilenameIdResult()

    for path in iter_player_data_files(root):
        parsed = parse_filename_ids(path)
        if parsed is None:
            result.invalid_filenames.append(str(path))
            continue

        expected_user_id, expected_match_id = parsed

        try:
            table = pq.read_table(path, columns=["user_id", "match_id"])
        except Exception as error:
            result.unreadable_files.append(f"{path}: {error}")
            continue

        result.files_checked += 1
        data = table.to_pydict()
        user_ids = {str(value) for value in data["user_id"] if value is not None}
        match_ids = {str(value) for value in data["match_id"] if value is not None}
        result.rows_checked += len(data["user_id"])

        if len(user_ids) != 1 or len(match_ids) != 1:
            result.internally_inconsistent_files.append(
                f"{path}: user_ids={sorted(user_ids)} match_ids={sorted(match_ids)}"
            )
            continue

        if user_ids != {expected_user_id} or match_ids != {expected_match_id}:
            result.mismatched_files.append(
                f"{path}: filename=({expected_user_id}, {expected_match_id}) "
                f"data=({next(iter(user_ids))}, {next(iter(match_ids))})"
            )

    return result


class FilenameIdTest(unittest.TestCase):
    def test_filename_ids_match_internal_columns(self) -> None:
        result = run_filename_id_test()
        self.assertEqual([], result.invalid_filenames)
        self.assertEqual([], result.unreadable_files)
        self.assertEqual([], result.internally_inconsistent_files)
        self.assertEqual([], result.mismatched_files)
        self.assertEqual(1243, result.files_checked)


def main() -> None:
    result = run_filename_id_test()
    print("Filename ID test")
    print(f"Files checked: {result.files_checked}")
    print(f"Rows checked: {result.rows_checked}")
    print(f"Invalid filenames: {len(result.invalid_filenames)}")
    print(f"Unreadable files: {len(result.unreadable_files)}")
    print(f"Internally inconsistent files: {len(result.internally_inconsistent_files)}")
    print(f"Mismatched files: {len(result.mismatched_files)}")

    assert not result.invalid_filenames, result.invalid_filenames[:5]
    assert not result.unreadable_files, result.unreadable_files[:5]
    assert not result.internally_inconsistent_files, result.internally_inconsistent_files[:5]
    assert not result.mismatched_files, result.mismatched_files[:5]


if __name__ == "__main__":
    main()
