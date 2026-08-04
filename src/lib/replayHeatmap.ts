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

const heatmapStampCache = new Map<string, HTMLCanvasElement>();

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
  if (!points.length || !Number.isFinite(area.side) || area.side <= 0) {
    return;
  }

  const radius = Math.max(8, area.side * ((options.size ?? 1) / 1000));
  const alpha = clamp((options.brightness ?? 100) / 100, 0.01, 1.5);
  if (!Number.isFinite(radius)) {
    return;
  }

  const diameter = Math.ceil(radius * 2);
  const stamps = new Map<ReplayIconEventName, HTMLCanvasElement>();

  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  try {
    for (const point of points) {
      const x = area.left + (point.px / 1024) * area.side;
      const y = area.top + (point.py / 1024) * area.side;
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        continue;
      }

      let stamp = stamps.get(point.event);
      if (!stamp) {
        stamp = getHeatmapStamp(point.event, diameter, radius, alpha);
        stamps.set(point.event, stamp);
      }

      ctx.drawImage(stamp, x - diameter / 2, y - diameter / 2);
    }
  } finally {
    ctx.restore();
  }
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

function getHeatmapStamp(
  eventName: ReplayIconEventName,
  diameter: number,
  radius: number,
  alpha: number,
): HTMLCanvasElement {
  const color = getReplayEventColor(eventName);
  const cacheKey = `${color}:${diameter}:${radius.toFixed(3)}:${alpha.toFixed(3)}`;
  const cachedStamp = heatmapStampCache.get(cacheKey);
  if (cachedStamp) {
    return cachedStamp;
  }

  const stamp = document.createElement('canvas');
  stamp.width = diameter;
  stamp.height = diameter;

  const stampContext = stamp.getContext('2d');
  if (!stampContext) {
    return stamp;
  }

  const center = diameter / 2;
  const gradient = stampContext.createRadialGradient(center, center, 0, center, center, radius);
  gradient.addColorStop(0, withAlpha(color, 0.8 * alpha));
  gradient.addColorStop(0.45, withAlpha(color, 0.34 * alpha));
  gradient.addColorStop(1, `${color}00`);

  stampContext.fillStyle = gradient;
  stampContext.beginPath();
  stampContext.arc(center, center, radius, 0, Math.PI * 2);
  stampContext.fill();

  heatmapStampCache.set(cacheKey, stamp);
  return stamp;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
