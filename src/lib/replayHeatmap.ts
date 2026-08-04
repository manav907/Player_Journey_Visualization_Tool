import { REPLAY_EVENT_ICON_NAMES, getReplayEventColor, type ReplayIconEventName } from './replayIconStyles';
import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';
import { POSITION_EVENTS } from './replayMatchState';

export interface ReplayHeatmapPoint {
  event: ReplayIconEventName;
  px: number;
  py: number;
  playerId: string;
  t: number;
}

export function getReplayHeatmapPoints(
  match: ReplayMatch,
  options: {
    currentTime?: number;
    selectedPlayerIds?: Set<string>;
    selectedEvents?: Set<ReplayEventName>;
    filter?: (event: ReplayEvent & { event: ReplayIconEventName }) => boolean;
  } = {},
): ReplayHeatmapPoint[] {
  const points: ReplayHeatmapPoint[] = [];

  for (const event of match.events) {
    if (
      !isReplayHeatmapEvent(event) ||
      POSITION_EVENTS.has(event.event) ||
      (typeof options.currentTime === 'number' && event.t > options.currentTime) ||
      (options.selectedPlayerIds && !options.selectedPlayerIds.has(event.playerId)) ||
      (options.selectedEvents && !options.selectedEvents.has(event.event)) ||
      (options.filter && !options.filter(event))
    ) {
      continue;
    }

    points.push({
      event: event.event,
      px: event.px,
      py: event.py,
      playerId: event.playerId,
      t: event.t,
    });
  }

  return points;
}

export function drawReplayHeatmap(
  ctx: CanvasRenderingContext2D,
  area: { left: number; top: number; side: number },
  points: ReplayHeatmapPoint[],
  options: {
    size?: number;
    brightness?: number;
  } = {},
): void {
  const radius = Math.max(8, area.side * ((options.size ?? 1) / 1000));
  const alpha = clamp((options.brightness ?? 100) / 100, 0.01, 1.5);
  ctx.globalCompositeOperation = 'screen';

  for (const point of points) {
    const x = area.left + (point.px / 1024) * area.side;
    const y = area.top + (point.py / 1024) * area.side;
    const color = getReplayEventColor(point.event);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, withAlpha(color, 0.8 * alpha));
    gradient.addColorStop(0.45, withAlpha(color, 0.34 * alpha));
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
}

function isReplayHeatmapEvent(event: ReplayEvent): event is ReplayEvent & { event: ReplayIconEventName } {
  return REPLAY_EVENT_ICON_NAMES.includes(event.event as ReplayIconEventName);
}

function withAlpha(color: string, alpha: number): string {
  const normalizedAlpha = Math.round(clamp(alpha, 0, 1) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${color}${normalizedAlpha}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
