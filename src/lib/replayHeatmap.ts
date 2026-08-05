import { REPLAY_EVENT_ICON_NAMES, getReplayEventColor, type ReplayIconEventName } from './replayIconStyles';
import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';
import { POSITION_EVENTS } from './replayMatchState';

export type ReplayHeatmapFilterName = ReplayIconEventName | 'CombatZones';

export interface ReplayHeatmapPoint {
  event: ReplayIconEventName;
  px: number;
  py: number;
  playerId: string;
  t: number;
}

interface ReplayHeatmapLayerOptions {
  size?: number;
  brightness?: number;
  threshold?: number;
  resolution?: number;
}

interface HeatmapKernel {
  radius: number;
  offsets: Array<{ dx: number; dy: number; weight: number }>;
}

interface HeatmapLayerEntry {
  cacheKey: string;
  canvas: HTMLCanvasElement;
}

interface EventDensityLayer {
  eventName: ReplayIconEventName;
  density: Float32Array;
}

interface RasterHeatmapPoint {
  event: ReplayIconEventName;
  centerX: number;
  centerY: number;
}

const defaultHeatmapResolution = 512;
const defaultHeatmapSize = 28;
export const defaultHeatmapBrightness = 500;
export const maxHeatmapBrightness = 1000;
export const REPLAY_HEATMAP_EVENTS = [
  'Kill',
  'Killed',
  'BotKill',
  'BotKilled',
  'KilledByStorm',
  'Loot',
] as const satisfies readonly ReplayIconEventName[];
export const REPLAY_HEATMAP_COMBAT_ZONE_EVENTS = [
  'Kill',
  'Killed',
  'BotKill',
  'BotKilled',
] as const satisfies readonly ReplayIconEventName[];
export const REPLAY_HEATMAP_FILTERS = [
  ...REPLAY_HEATMAP_EVENTS,
  'CombatZones',
] as const satisfies readonly ReplayHeatmapFilterName[];
export const combatZonesHeatmapColor = '#ef4444';
export const heatmapControlHelpText = {
  dateRange: 'Controls which source-data days are included in the standalone heatmap.',
  size: 'Controls how far each qualifying heat point spreads visually. It does not change which events pass threshold.',
  brightness: 'Controls heatmap visibility. 0% is invisible and 100% is the maximum heatmap intensity.',
  threshold: 'Filters out low-density areas using stable local event support. Higher values show only stronger clusters.',
} as const;
const heatmapBrightnessDisplayScale = 10;
const heatmapKernelCache = new Map<number, HeatmapKernel>();
const heatmapLayerCache = new WeakMap<ReplayHeatmapPoint[], HeatmapLayerEntry>();
const replayHeatmapEventSet = new Set<ReplayEventName>(REPLAY_HEATMAP_EVENTS);
const replayHeatmapCombatZoneEventSet = new Set<ReplayEventName>(REPLAY_HEATMAP_COMBAT_ZONE_EVENTS);
const replayHeatmapFilterSet = new Set<ReplayHeatmapFilterName>(REPLAY_HEATMAP_FILTERS);

export function formatHeatmapBrightnessLabel(value: number): string {
  const displayValue = Math.round(clamp(value, 0, maxHeatmapBrightness) / heatmapBrightnessDisplayScale);
  return `${displayValue}%`;
}

export function getReplayHeatmapFilterEvents(filterName: ReplayHeatmapFilterName): ReplayIconEventName[] {
  return filterName === 'CombatZones' ? [...REPLAY_HEATMAP_COMBAT_ZONE_EVENTS] : [filterName];
}

export function getReplayHeatmapFilterIconEvent(filterName: ReplayHeatmapFilterName): ReplayIconEventName {
  return filterName === 'CombatZones' ? 'Kill' : filterName;
}

export function getReplayHeatmapFilterLabel(filterName: ReplayHeatmapFilterName): string {
  return filterName === 'CombatZones' ? 'Combat Zones' : filterName;
}

export function getReplayHeatmapFilterColor(filterName: ReplayHeatmapFilterName): string {
  return filterName === 'CombatZones' ? combatZonesHeatmapColor : getReplayEventColor(filterName);
}

export function isReplayHeatmapEventName(eventName: ReplayEventName): eventName is ReplayIconEventName {
  return replayHeatmapEventSet.has(eventName);
}

export function isReplayHeatmapFilterName(value: unknown): value is ReplayHeatmapFilterName {
  return typeof value === 'string' && replayHeatmapFilterSet.has(value as ReplayHeatmapFilterName);
}

export function isReplayCombatZoneEvent(eventName: ReplayEventName): eventName is ReplayIconEventName {
  return replayHeatmapCombatZoneEventSet.has(eventName);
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
  options: ReplayHeatmapLayerOptions = {},
): void {
  if (!points.length || !Number.isFinite(area.side) || area.side <= 0) {
    return;
  }

  const layer = getReplayHeatmapLayer(points, options);
  if (!layer) {
    return;
  }

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(layer, area.left, area.top, area.side, area.side);
  ctx.restore();
}

function getReplayHeatmapLayer(
  points: ReplayHeatmapPoint[],
  options: ReplayHeatmapLayerOptions,
): HTMLCanvasElement | undefined {
  const resolution = normalizeResolution(options.resolution);
  const radius = normalizeRadius(options.size, resolution);
  const brightness = clamp((options.brightness ?? defaultHeatmapBrightness) / 100, 0, maxHeatmapBrightness / 100);
  const threshold = clamp((options.threshold ?? 5) / 100, 0, 0.85);
  if (brightness <= 0) {
    return undefined;
  }
  const cacheKey = `${resolution}:${radius}:${brightness.toFixed(3)}:${threshold.toFixed(3)}:${points.length}`;
  const cachedLayer = heatmapLayerCache.get(points);

  if (cachedLayer?.cacheKey === cacheKey) {
    return cachedLayer.canvas;
  }

  const layer = createReplayHeatmapLayer(points, {
    resolution,
    radius,
    brightness,
    threshold,
  });
  heatmapLayerCache.set(points, {
    cacheKey,
    canvas: layer,
  });

  return layer;
}

function createReplayHeatmapLayer(
  points: ReplayHeatmapPoint[],
  options: {
    resolution: number;
    radius: number;
    brightness: number;
    threshold: number;
  },
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = options.resolution;
  canvas.height = options.resolution;

  const context = canvas.getContext('2d');
  if (!context) {
    return canvas;
  }

  const imageData = context.createImageData(options.resolution, options.resolution);
  const eventDensityLayers: EventDensityLayer[] = [];
  const rasterPoints = getRasterHeatmapPoints(points, options.resolution);
  const thresholdRadius = normalizeRadius(defaultHeatmapSize, options.resolution);
  const thresholdDensity = createDensityBuffer(rasterPoints, undefined, options.resolution, thresholdRadius);
  const maxThresholdDensity = getMaxDensity(thresholdDensity);
  const visiblePoints = filterPointsByThreshold(
    rasterPoints,
    thresholdDensity,
    maxThresholdDensity,
    options.threshold,
    options.resolution,
  );

  if (visiblePoints.length <= 0) {
    return canvas;
  }

  const combinedVisualDensity = createDensityBuffer(visiblePoints, undefined, options.resolution, options.radius);
  const maxDensity = getMaxDensity(combinedVisualDensity);

  if (maxDensity <= 0) {
    return canvas;
  }

  for (const eventName of REPLAY_EVENT_ICON_NAMES) {
    const density = createDensityBuffer(visiblePoints, eventName, options.resolution, options.radius);
    eventDensityLayers.push({ eventName, density });
  }

  for (const eventDensityLayer of eventDensityLayers) {
    colorizeDensityBuffer(imageData.data, eventDensityLayer, maxDensity, options);
  }

  context.putImageData(imageData, 0, 0);
  return canvas;
}

function createDensityBuffer(
  points: RasterHeatmapPoint[],
  eventName: ReplayIconEventName | undefined,
  resolution: number,
  radius: number,
): Float32Array {
  const density = new Float32Array(resolution * resolution);
  const kernel = getHeatmapKernel(radius);

  for (const point of points) {
    if (eventName && point.event !== eventName) {
      continue;
    }

    for (const offset of kernel.offsets) {
      const x = point.centerX + offset.dx;
      const y = point.centerY + offset.dy;

      if (x < 0 || x >= resolution || y < 0 || y >= resolution) {
        continue;
      }

      density[y * resolution + x] += offset.weight;
    }
  }

  return density;
}

function getRasterHeatmapPoints(points: ReplayHeatmapPoint[], resolution: number): RasterHeatmapPoint[] {
  return points.map((point) => ({
    event: point.event,
    centerX: clamp(Math.round((point.px / 1024) * (resolution - 1)), 0, resolution - 1),
    centerY: clamp(Math.round((point.py / 1024) * (resolution - 1)), 0, resolution - 1),
  }));
}

function filterPointsByThreshold(
  points: RasterHeatmapPoint[],
  thresholdDensity: Float32Array,
  maxThresholdDensity: number,
  threshold: number,
  resolution: number,
): RasterHeatmapPoint[] {
  if (threshold <= 0 || maxThresholdDensity <= 0) {
    return points;
  }

  return points.filter((point) => {
    const density = thresholdDensity[point.centerY * resolution + point.centerX];
    return density / maxThresholdDensity >= threshold;
  });
}

function colorizeDensityBuffer(
  target: Uint8ClampedArray,
  eventDensityLayer: EventDensityLayer,
  maxDensity: number,
  options: {
    brightness: number;
    threshold: number;
  },
): void {
  const color = parseHexColor(getReplayEventColor(eventDensityLayer.eventName));

  for (let index = 0; index < eventDensityLayer.density.length; index += 1) {
    const normalizedDensity = eventDensityLayer.density[index] / maxDensity;
    const intensity = Math.sqrt(clamp(normalizedDensity, 0, 1));
    const alpha = clamp(intensity * 1.18 * options.brightness, 0, 1);
    if (alpha <= 0) {
      continue;
    }

    blendPixel(target, index * 4, color, alpha);
  }
}

function blendPixel(
  target: Uint8ClampedArray,
  offset: number,
  color: { r: number; g: number; b: number },
  alpha: number,
): void {
  const destinationAlpha = target[offset + 3] / 255;
  const outputAlpha = alpha + destinationAlpha * (1 - alpha);

  if (outputAlpha <= 0) {
    return;
  }

  target[offset] = Math.round((color.r * alpha + target[offset] * destinationAlpha * (1 - alpha)) / outputAlpha);
  target[offset + 1] = Math.round((color.g * alpha + target[offset + 1] * destinationAlpha * (1 - alpha)) / outputAlpha);
  target[offset + 2] = Math.round((color.b * alpha + target[offset + 2] * destinationAlpha * (1 - alpha)) / outputAlpha);
  target[offset + 3] = Math.round(outputAlpha * 255);
}

function getHeatmapKernel(radius: number): HeatmapKernel {
  const cachedKernel = heatmapKernelCache.get(radius);
  if (cachedKernel) {
    return cachedKernel;
  }

  const offsets: HeatmapKernel['offsets'] = [];
  const radiusSquared = radius * radius;

  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      const distanceSquared = dx * dx + dy * dy;
      if (distanceSquared > radiusSquared) {
        continue;
      }

      const normalizedDistance = Math.sqrt(distanceSquared) / radius;
      const weight = Math.exp(-4 * normalizedDistance * normalizedDistance);
      offsets.push({ dx, dy, weight });
    }
  }

  const kernel = { radius, offsets };
  heatmapKernelCache.set(radius, kernel);
  return kernel;
}

function isReplayHeatmapEvent(event: ReplayEvent): event is ReplayEvent & { event: ReplayIconEventName } {
  return REPLAY_EVENT_ICON_NAMES.includes(event.event as ReplayIconEventName);
}

function normalizeResolution(value: number | undefined): number {
  return Math.round(clamp(value ?? defaultHeatmapResolution, 128, 768));
}

function normalizeRadius(size: number | undefined, resolution: number): number {
  return Math.round(clamp(resolution * ((size ?? defaultHeatmapSize) / 1000), 8, resolution / 5));
}

function getMaxDensity(density: Float32Array): number {
  let maxDensity = 0;
  for (const value of density) {
    maxDensity = Math.max(maxDensity, value);
  }

  return maxDensity;
}

function parseHexColor(color: string): { r: number; g: number; b: number } {
  const normalized = color.replace('#', '');
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
