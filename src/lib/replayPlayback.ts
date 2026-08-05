import type { ReplayEvent, ReplayMatch } from '../types/replay';

export const assumedFullMatchDurationMs = 20 * 60 * 1000;
export const assumedExtractionCountdownMs = 10 * 1000;

export function getReplayPresentationDurationMs(match: ReplayMatch): number {
  return normalizeDurationMs(
    match.playback?.presentationDurationMs ??
      match.playback?.replayDurationMs ??
      match.playback?.durationMs ??
      match.durationMs,
  );
}

export function getReplayRawTimestampSpanMs(match: ReplayMatch): number {
  return normalizeDurationMs(match.playback?.rawTsSpanMs ?? match.playback?.rawDurationMs ?? 0);
}

export function getAssumedFullMatchDurationMs(match?: ReplayMatch): number {
  return normalizeDurationMs(match?.playback?.assumedFullMatchDurationMs ?? assumedFullMatchDurationMs);
}

export function getAssumedExtractionCountdownMs(match?: ReplayMatch): number {
  return normalizeDurationMs(match?.playback?.assumedExtractionCountdownMs ?? assumedExtractionCountdownMs);
}

export function getReplayTimeBasisLabel(match?: ReplayMatch): string {
  const basis = match?.playback?.timeBasis ?? match?.playback?.mode;

  switch (basis) {
    case 'raw-timestamp':
      return 'Raw timestamp order';
    case 'assumed-match-percent':
      return 'Assumed match percent';
    case 'assumed-match-sequence':
      return 'Event order mapped to assumed match';
    case 'normalized-event-order':
    case 'normalized-sequence':
    default:
      return 'Normalized event order';
  }
}

export function getReplayCoverageLabel(match?: ReplayMatch): string {
  switch (match?.playback?.coverage) {
    case 'complete':
      return 'Complete';
    case 'partial':
      return 'Partial';
    case 'partial-unknown':
    default:
      return 'Partial / unknown';
  }
}

export function getReplayEventOrdinal(event: ReplayEvent, fallbackIndex = 0): number {
  return Math.max(1, Math.floor(event.sequence ?? fallbackIndex) + 1);
}

export function formatReplayClock(value: number): string {
  const totalSeconds = Math.floor(normalizeDurationMs(value) / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function formatPreciseReplayDuration(value: number): string {
  const normalizedValue = normalizeDurationMs(value);

  if (normalizedValue < 1000) {
    return `${Math.round(normalizedValue)} ms`;
  }

  if (normalizedValue < 10_000 && normalizedValue % 1000 !== 0) {
    const seconds = Math.floor(normalizedValue / 1000);
    const milliseconds = Math.round(normalizedValue % 1000)
      .toString()
      .padStart(3, '0');
    return `${seconds}.${milliseconds} s`;
  }

  return formatReplayClock(normalizedValue);
}

function normalizeDurationMs(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}
