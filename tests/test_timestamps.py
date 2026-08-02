from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any
import unittest

import pyarrow.parquet as pq

try:
    from tests.data_helpers import iter_player_data_files
except ModuleNotFoundError:
    from data_helpers import iter_player_data_files


@dataclass
class TimestampResult:
    files_checked: int = 0
    rows_checked: int = 0
    files_without_ts: list[str] = field(default_factory=list)
    files_all_null_ts: list[str] = field(default_factory=list)
    files_single_distinct_ts: list[str] = field(default_factory=list)
    files_non_monotonic: list[str] = field(default_factory=list)
    min_ts: datetime | None = None
    max_ts: datetime | None = None
    multi_file_matches: int = 0
    multi_file_matches_with_overlapping_ranges: int = 0


def run_timestamp_test(root: Path = Path("data/telemetry")) -> TimestampResult:
    result = TimestampResult()
    match_ranges: dict[str, list[tuple[datetime, datetime]]] = defaultdict(list)

    for path in iter_player_data_files(root):
        table = pq.read_table(path, columns=["match_id", "ts"])
        data = table.to_pydict()
        result.files_checked += 1
        result.rows_checked += len(data.get("ts", []))

        if "ts" not in data:
            result.files_without_ts.append(str(path))
            continue

        values = [value for value in data["ts"] if value is not None]
        if not values:
            result.files_all_null_ts.append(str(path))
            continue

        distinct_values = set(values)
        if len(distinct_values) == 1:
            result.files_single_distinct_ts.append(str(path))

        if any(values[index] > values[index + 1] for index in range(len(values) - 1)):
            result.files_non_monotonic.append(str(path))

        file_min = min(values)
        file_max = max(values)
        result.min_ts = file_min if result.min_ts is None or file_min < result.min_ts else result.min_ts
        result.max_ts = file_max if result.max_ts is None or file_max > result.max_ts else result.max_ts

        match_ids = {str(value) for value in data["match_id"] if value is not None}
        for match_id in match_ids:
            match_ranges[match_id].append((file_min, file_max))

    for ranges in match_ranges.values():
        if len(ranges) < 2:
            continue

        result.multi_file_matches += 1
        sorted_ranges = sorted(ranges)
        if ranges_overlap(sorted_ranges):
            result.multi_file_matches_with_overlapping_ranges += 1

    return result


def ranges_overlap(ranges: list[tuple[Any, Any]]) -> bool:
    return any(ranges[index][1] >= ranges[index + 1][0] for index in range(len(ranges) - 1))


class TimestampUsefulnessTest(unittest.TestCase):
    def test_timestamps_have_relative_ordering_signal(self) -> None:
        result = run_timestamp_test()
        self.assertEqual([], result.files_without_ts)
        self.assertEqual([], result.files_all_null_ts)
        self.assertEqual([], result.files_single_distinct_ts)
        self.assertGreater(result.multi_file_matches_with_overlapping_ranges, 0)
        self.assertEqual(1243, result.files_checked)


def main() -> None:
    result = run_timestamp_test()
    print("Timestamp usefulness test")
    print(f"Files checked: {result.files_checked}")
    print(f"Rows checked: {result.rows_checked}")
    print(f"Files without ts: {len(result.files_without_ts)}")
    print(f"Files with all-null ts: {len(result.files_all_null_ts)}")
    print(f"Files with only one distinct ts: {len(result.files_single_distinct_ts)}")
    print(f"Files not already monotonic by ts: {len(result.files_non_monotonic)}")
    print(f"Minimum ts: {result.min_ts}")
    print(f"Maximum ts: {result.max_ts}")
    print(f"Multi-file matches: {result.multi_file_matches}")
    print(
        "Multi-file matches with overlapping timestamp ranges: "
        f"{result.multi_file_matches_with_overlapping_ranges}"
    )

    assert not result.files_without_ts, result.files_without_ts[:5]
    assert not result.files_all_null_ts, result.files_all_null_ts[:5]
    assert not result.files_single_distinct_ts, result.files_single_distinct_ts[:5]
    assert result.multi_file_matches_with_overlapping_ranges > 0


if __name__ == "__main__":
    main()
