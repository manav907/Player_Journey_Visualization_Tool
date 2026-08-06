import { getReplayEventColor, type ReplayIconEventName } from './replayIconStyles';
import type { PlayerType, ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';

export type ReplayHeatmapTravelFilterName = 'PlayerTravel' | 'BotTravel' | 'AllEntityTravel';
export type ReplayHeatmapSpawnFilterName = 'PlayerSpawns' | 'BotSpawns' | 'AllEntitySpawns';
export type ReplayHeatmapLastSafeFilterName = 'PlayerLastSafePos' | 'BotLastSafePos' | 'AllEntityLastSafePos';
export type ReplayHeatmapFilterName =
  | ReplayIconEventName
  | 'CombatZones'
  | 'LootToCombat'
  | ReplayHeatmapTravelFilterName
  | ReplayHeatmapSpawnFilterName
  | ReplayHeatmapLastSafeFilterName;
export type ReplayHeatmapPointEventName = ReplayIconEventName | 'Position' | 'BotPosition';

export interface ReplayHeatmapPoint {
  event: ReplayHeatmapPointEventName;
  px: number;
  py: number;
  playerId: string;
  t: number;
}

interface ReplayHeatmapLayerOptions {
  size?: number;
  opacity?: number;
  threshold?: number;
  resolution?: number;
  filterName?: ReplayHeatmapFilterName;
}

interface HeatmapKernel {
  radius: number;
  offsets: Array<{ dx: number; dy: number; weight: number }>;
}

interface HeatmapLayerEntry {
  cacheKey: string;
  canvas: HTMLCanvasElement;
}

interface HeatmapColor {
  r: number;
  g: number;
  b: number;
}

interface HeatmapColorStop {
  position: number;
  color: HeatmapColor;
}

interface RatioHeatmapPalette {
  cold: HeatmapColor;
  neutral: HeatmapColor;
  hot: HeatmapColor;
}

interface RasterHeatmapPoint {
  event: ReplayHeatmapPointEventName;
  centerX: number;
  centerY: number;
}

const defaultHeatmapResolution = 512;
const defaultHeatmapSize = 28;
export const defaultHeatmapOpacity = 100;
export const maxHeatmapOpacity = 100;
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
export const REPLAY_HEATMAP_TRAVEL_FILTERS = [
  'PlayerTravel',
  'BotTravel',
  'AllEntityTravel',
] as const satisfies readonly ReplayHeatmapTravelFilterName[];
export const REPLAY_HEATMAP_SPAWN_FILTERS = [
  'PlayerSpawns',
  'BotSpawns',
  'AllEntitySpawns',
] as const satisfies readonly ReplayHeatmapSpawnFilterName[];
export const REPLAY_HEATMAP_LAST_SAFE_FILTERS = [
  'PlayerLastSafePos',
  'BotLastSafePos',
  'AllEntityLastSafePos',
] as const satisfies readonly ReplayHeatmapLastSafeFilterName[];
export const REPLAY_HEATMAP_POSITION_EVENTS = [
  'Position',
  'BotPosition',
] as const satisfies readonly ReplayHeatmapPointEventName[];
export const REPLAY_HEATMAP_FILTERS = [
  ...REPLAY_HEATMAP_EVENTS,
  'CombatZones',
  'LootToCombat',
  ...REPLAY_HEATMAP_SPAWN_FILTERS,
  ...REPLAY_HEATMAP_LAST_SAFE_FILTERS,
  ...REPLAY_HEATMAP_TRAVEL_FILTERS,
] as const satisfies readonly ReplayHeatmapFilterName[];
export const combatZonesHeatmapColor = '#ef4444';
export const lootToCombatHeatmapHotColor = '#2563eb';
export const lootToCombatHeatmapColdColor = '#f97316';
export const playerTravelHeatmapColor = '#2563eb';
export const botTravelHeatmapColor = '#f59e0b';
export const allEntityTravelHeatmapColor = '#64748b';
export const playerSpawnHeatmapColor = '#10b981';
export const botSpawnHeatmapColor = '#f59e0b';
export const allEntitySpawnHeatmapColor = '#14b8a6';
export const playerLastSafePosHeatmapColor = '#4f46e5';
export const botLastSafePosHeatmapColor = '#ea580c';
export const allEntityLastSafePosHeatmapColor = '#0d9488';
export const heatmapControlHelpText = {
  dateRange: 'Controls which source-data days are included in the standalone heatmap.',
  opacity: 'Controls the overall transparency of the heatmap overlay. 0% is invisible and 100% is fully opaque.',
  threshold: 'Filters out low-density areas using stable local event support. Higher values show only stronger heat areas.',
  smoothing: 'Controls how far each qualifying heat point spreads into the density field. Higher values create smoother, broader heat areas.',
} as const;
const heatmapNormalizationPercentile = 0.985;
const heatmapThresholdPercentile = 0.985;
const densityHeatmapColorStops: HeatmapColorStop[] = [
  { position: 0, color: parseHexColor('#22c55e') },
  { position: 0.34, color: parseHexColor('#fde047') },
  { position: 0.66, color: parseHexColor('#f97316') },
  { position: 1, color: parseHexColor('#dc2626') },
];
const heatmapKernelCache = new Map<number, HeatmapKernel>();
const heatmapLayerCache = new WeakMap<ReplayHeatmapPoint[], HeatmapLayerEntry>();
const replayHeatmapEventSet = new Set<ReplayEventName>(REPLAY_HEATMAP_EVENTS);
const replayHeatmapPointEventSet = new Set<ReplayEventName>([
  ...REPLAY_HEATMAP_EVENTS,
  ...REPLAY_HEATMAP_POSITION_EVENTS,
]);
const replayHeatmapCombatZoneEventSet = new Set<ReplayEventName>(REPLAY_HEATMAP_COMBAT_ZONE_EVENTS);
const replayHeatmapFilterSet = new Set<ReplayHeatmapFilterName>(REPLAY_HEATMAP_FILTERS);
const replayHeatmapDeathEventSet = new Set<ReplayEventName>(['Killed', 'BotKilled', 'KilledByStorm']);

export function formatHeatmapOpacityLabel(value: number): string {
  const displayValue = Math.round(Number.isFinite(value) ? value : defaultHeatmapOpacity);
  return `${displayValue}%`;
}

export function getReplayHeatmapFilterEvents(filterName: ReplayHeatmapFilterName): ReplayHeatmapPointEventName[] {
  if (filterName === 'CombatZones') {
    return [...REPLAY_HEATMAP_COMBAT_ZONE_EVENTS];
  }

  if (filterName === 'LootToCombat') {
    return ['Loot', ...REPLAY_HEATMAP_COMBAT_ZONE_EVENTS];
  }

  if (filterName === 'PlayerTravel') {
    return ['Position'];
  }

  if (filterName === 'PlayerSpawns') {
    return ['Position'];
  }

  if (filterName === 'BotTravel') {
    return ['BotPosition'];
  }

  if (filterName === 'BotSpawns') {
    return ['BotPosition'];
  }

  if (filterName === 'AllEntityTravel') {
    return ['Position', 'BotPosition'];
  }

  if (filterName === 'AllEntitySpawns') {
    return ['Position', 'BotPosition'];
  }

  if (filterName === 'PlayerLastSafePos') {
    return ['Position'];
  }

  if (filterName === 'BotLastSafePos') {
    return ['BotPosition'];
  }

  if (filterName === 'AllEntityLastSafePos') {
    return ['Position', 'BotPosition'];
  }

  return [filterName];
}

export function getReplayHeatmapFilterIconEvent(filterName: ReplayHeatmapFilterName): ReplayEventName | undefined {
  if (filterName === 'CombatZones') {
    return 'Kill';
  }

  if (filterName === 'LootToCombat') {
    return 'Loot';
  }

  if (
    isReplayTravelHeatmapFilter(filterName) ||
    isReplaySpawnHeatmapFilter(filterName) ||
    isReplayLastSafeHeatmapFilter(filterName)
  ) {
    return undefined;
  }

  return filterName;
}

export function getReplayHeatmapFilterPlayerType(filterName: ReplayHeatmapFilterName): PlayerType | undefined {
  if (
    filterName === 'PlayerTravel' ||
    filterName === 'AllEntityTravel' ||
    filterName === 'PlayerSpawns' ||
    filterName === 'AllEntitySpawns' ||
    filterName === 'PlayerLastSafePos' ||
    filterName === 'AllEntityLastSafePos'
  ) {
    return 'human';
  }

  if (filterName === 'BotTravel' || filterName === 'BotSpawns' || filterName === 'BotLastSafePos') {
    return 'bot';
  }

  return undefined;
}

export function getReplayHeatmapFilterLabel(filterName: ReplayHeatmapFilterName): string {
  if (filterName === 'CombatZones') {
    return 'Combat Zones';
  }

  if (filterName === 'LootToCombat') {
    return 'Loot to Combat';
  }

  if (filterName === 'PlayerSpawns') {
    return 'Player First Seen';
  }

  if (filterName === 'BotSpawns') {
    return 'Bot First Seen';
  }

  if (filterName === 'AllEntitySpawns') {
    return 'All Entity First Seen';
  }

  if (filterName === 'PlayerLastSafePos') {
    return 'Player Last Safe Pos';
  }

  if (filterName === 'BotLastSafePos') {
    return 'Bot Last Safe Pos';
  }

  if (filterName === 'AllEntityLastSafePos') {
    return 'All Entity Last Safe Pos';
  }

  if (filterName === 'PlayerTravel') {
    return 'Player Travel';
  }

  if (filterName === 'BotTravel') {
    return 'Bot Travel';
  }

  if (filterName === 'AllEntityTravel') {
    return 'All Entity Travel';
  }

  return filterName;
}

export function getReplayHeatmapFilterColor(filterName: ReplayHeatmapFilterName): string {
  if (filterName === 'CombatZones') {
    return combatZonesHeatmapColor;
  }

  if (filterName === 'LootToCombat') {
    return lootToCombatHeatmapHotColor;
  }

  if (filterName === 'PlayerSpawns') {
    return playerSpawnHeatmapColor;
  }

  if (filterName === 'BotSpawns') {
    return botSpawnHeatmapColor;
  }

  if (filterName === 'AllEntitySpawns') {
    return allEntitySpawnHeatmapColor;
  }

  if (filterName === 'PlayerLastSafePos') {
    return playerLastSafePosHeatmapColor;
  }

  if (filterName === 'BotLastSafePos') {
    return botLastSafePosHeatmapColor;
  }

  if (filterName === 'AllEntityLastSafePos') {
    return allEntityLastSafePosHeatmapColor;
  }

  if (filterName === 'PlayerTravel') {
    return playerTravelHeatmapColor;
  }

  if (filterName === 'BotTravel') {
    return botTravelHeatmapColor;
  }

  if (filterName === 'AllEntityTravel') {
    return allEntityTravelHeatmapColor;
  }

  return getReplayEventColor(filterName);
}

export function isReplayLootToCombatFilter(filterName: ReplayHeatmapFilterName): boolean {
  return filterName === 'LootToCombat';
}

export function isReplayTravelHeatmapFilter(filterName: ReplayHeatmapFilterName): filterName is ReplayHeatmapTravelFilterName {
  return filterName === 'PlayerTravel' || filterName === 'BotTravel' || filterName === 'AllEntityTravel';
}

export function isReplaySpawnHeatmapFilter(filterName: ReplayHeatmapFilterName): filterName is ReplayHeatmapSpawnFilterName {
  return filterName === 'PlayerSpawns' || filterName === 'BotSpawns' || filterName === 'AllEntitySpawns';
}

export function isReplayLastSafeHeatmapFilter(
  filterName: ReplayHeatmapFilterName,
): filterName is ReplayHeatmapLastSafeFilterName {
  return filterName === 'PlayerLastSafePos' || filterName === 'BotLastSafePos' || filterName === 'AllEntityLastSafePos';
}

export function isReplayHeatmapEventName(eventName: ReplayEventName): eventName is ReplayIconEventName {
  return replayHeatmapEventSet.has(eventName);
}

export function isReplayHeatmapPointEventName(eventName: ReplayEventName): eventName is ReplayHeatmapPointEventName {
  return replayHeatmapPointEventSet.has(eventName);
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
    selectedPlayerIds?: ReadonlySet<string>;
    selectedEvents?: ReadonlySet<ReplayEventName>;
    filterName?: ReplayHeatmapFilterName;
    filter?: (event: ReplayEvent & { event: ReplayHeatmapPointEventName }) => boolean;
  } = {},
): ReplayHeatmapPoint[] {
  if (options.filterName && isReplayLastSafeHeatmapFilter(options.filterName)) {
    return getReplayLastSafePoints(match, options);
  }

  const points: ReplayHeatmapPoint[] = [];
  const filterEvents = options.filterName ? new Set(getReplayHeatmapFilterEvents(options.filterName)) : undefined;
  const isSpawnFilter = options.filterName ? isReplaySpawnHeatmapFilter(options.filterName) : false;
  const spawnedPlayerIds = new Set<string>();

  for (const event of match.events) {
    if (
      !isReplayHeatmapPointEvent(event) ||
      (typeof options.currentTime === 'number' && event.t > options.currentTime) ||
      (options.selectedPlayerIds && !options.selectedPlayerIds.has(event.playerId)) ||
      (filterEvents && !filterEvents.has(event.event)) ||
      (!filterEvents && options.selectedEvents && !options.selectedEvents.has(event.event)) ||
      (options.filter && !options.filter(event))
    ) {
      continue;
    }

    if (isSpawnFilter) {
      if (spawnedPlayerIds.has(event.playerId)) {
        continue;
      }
      spawnedPlayerIds.add(event.playerId);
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

function getReplayLastSafePoints(
  match: ReplayMatch,
  options: {
    currentTime?: number;
    selectedPlayerIds?: ReadonlySet<string>;
    selectedEvents?: ReadonlySet<ReplayEventName>;
    filterName?: ReplayHeatmapFilterName;
    filter?: (event: ReplayEvent & { event: ReplayHeatmapPointEventName }) => boolean;
  },
): ReplayHeatmapPoint[] {
  const filterEvents = options.filterName ? new Set(getReplayHeatmapFilterEvents(options.filterName)) : undefined;
  const states = new Map<
    string,
    {
      hasDeathSignal: boolean;
      lastPosition?: ReplayEvent & { event: 'Position' | 'BotPosition' };
    }
  >();

  for (const event of match.events) {
    if ((typeof options.currentTime === 'number' && event.t > options.currentTime) ||
      (options.selectedPlayerIds && !options.selectedPlayerIds.has(event.playerId))) {
      continue;
    }

    const state = states.get(event.playerId) ?? { hasDeathSignal: false };

    if (replayHeatmapDeathEventSet.has(event.event)) {
      state.hasDeathSignal = true;
      states.set(event.playerId, state);
      continue;
    }

    if (
      !isPositionReplayHeatmapPointEvent(event) ||
      (filterEvents && !filterEvents.has(event.event)) ||
      (!filterEvents && options.selectedEvents && !options.selectedEvents.has(event.event)) ||
      (options.filter && !options.filter(event))
    ) {
      states.set(event.playerId, state);
      continue;
    }

    state.lastPosition = event;
    states.set(event.playerId, state);
  }

  const points: ReplayHeatmapPoint[] = [];

  for (const [playerId, state] of states.entries()) {
    if (state.hasDeathSignal || !state.lastPosition) {
      continue;
    }

    points.push({
      event: state.lastPosition.event,
      px: state.lastPosition.px,
      py: state.lastPosition.py,
      playerId,
      t: state.lastPosition.t,
    });
  }

  return points;
}

function isPositionPointEvent(eventName: ReplayHeatmapPointEventName): eventName is 'Position' | 'BotPosition' {
  return eventName === 'Position' || eventName === 'BotPosition';
}

function isPositionReplayHeatmapPointEvent(
  event: ReplayEvent,
): event is ReplayEvent & { event: 'Position' | 'BotPosition' } {
  return isReplayHeatmapPointEvent(event) && isPositionPointEvent(event.event);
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

  const opacity = normalizeOpacity(options.opacity);
  if (opacity <= 0) {
    return;
  }

  const layer = getReplayHeatmapLayer(points, options);
  if (!layer) {
    return;
  }

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity;
  ctx.drawImage(layer, area.left, area.top, area.side, area.side);
  ctx.restore();
}

function getReplayHeatmapLayer(
  points: ReplayHeatmapPoint[],
  options: ReplayHeatmapLayerOptions,
): HTMLCanvasElement | undefined {
  const resolution = normalizeResolution(options.resolution);
  const radius = normalizeRadius(options.size, resolution);
  const threshold = normalizeThreshold(options.threshold);
  const filterName = options.filterName ?? 'CombatZones';
  const cacheKey = `${filterName}:${resolution}:${radius}:${threshold.toFixed(3)}:${points.length}`;
  const cachedLayer = heatmapLayerCache.get(points);

  if (cachedLayer?.cacheKey === cacheKey) {
    return cachedLayer.canvas;
  }

  const layer =
    filterName === 'LootToCombat'
      ? createLootToCombatHeatmapLayer(points, {
          resolution,
          radius,
          threshold,
        })
      : createReplayHeatmapLayer(points, {
          resolution,
          radius,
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

  const rasterPoints = getRasterHeatmapPoints(points, options.resolution);
  if (!rasterPoints.length) {
    return canvas;
  }

  const visualDensity = createDensityBuffer(rasterPoints, undefined, options.resolution, options.radius);
  const densityScale = getDensityPercentile(visualDensity, heatmapNormalizationPercentile);
  if (densityScale <= 0) {
    return canvas;
  }

  const thresholdRadius = normalizeRadius(defaultHeatmapSize, options.resolution);
  const thresholdDensity = createDensityBuffer(rasterPoints, undefined, options.resolution, thresholdRadius);
  const thresholdScale = getDensityPercentile(thresholdDensity, heatmapThresholdPercentile) || getMaxDensity(thresholdDensity);
  const imageData = context.createImageData(options.resolution, options.resolution);

  colorizeDensityBuffer(
    imageData.data,
    visualDensity,
    thresholdDensity,
    thresholdScale,
    densityScale,
    options.threshold,
  );

  context.putImageData(imageData, 0, 0);
  return canvas;
}

function createLootToCombatHeatmapLayer(
  points: ReplayHeatmapPoint[],
  options: {
    resolution: number;
    radius: number;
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

  const rasterPoints = getRasterHeatmapPoints(points, options.resolution);
  const lootPoints = rasterPoints.filter((point) => point.event === 'Loot');
  const combatPoints = rasterPoints.filter((point) => isReplayCombatZoneEvent(point.event));

  if (!lootPoints.length && !combatPoints.length) {
    return canvas;
  }

  const thresholdRadius = normalizeRadius(defaultHeatmapSize, options.resolution);
  const thresholdDensity = createDensityBuffer(rasterPoints, undefined, options.resolution, thresholdRadius);
  const lootDensity = createDensityBuffer(lootPoints, undefined, options.resolution, options.radius);
  const combatDensity = createDensityBuffer(combatPoints, undefined, options.resolution, options.radius);
  const evidenceDensity = combineDensityBuffers(lootDensity, combatDensity);
  const evidenceScale = getDensityPercentile(evidenceDensity, heatmapNormalizationPercentile);
  if (evidenceScale <= 0) {
    return canvas;
  }

  const thresholdScale = getDensityPercentile(thresholdDensity, heatmapThresholdPercentile) || getMaxDensity(thresholdDensity);
  const lootBaseline = getPositiveDensityMean(lootDensity);
  const combatBaseline = getPositiveDensityMean(combatDensity);
  const imageData = context.createImageData(options.resolution, options.resolution);
  const palette: RatioHeatmapPalette = {
    cold: parseHexColor(lootToCombatHeatmapColdColor),
    neutral: parseHexColor('#f8fafc'),
    hot: parseHexColor(lootToCombatHeatmapHotColor),
  };

  colorizeLootToCombatBuffer(
    imageData.data,
    lootDensity,
    combatDensity,
    evidenceDensity,
    thresholdDensity,
    thresholdScale,
    evidenceScale,
    palette,
    {
      combatBaseline,
      lootBaseline,
      threshold: options.threshold,
    },
  );

  context.putImageData(imageData, 0, 0);
  return canvas;
}

function createDensityBuffer(
  points: RasterHeatmapPoint[],
  eventName: ReplayHeatmapPointEventName | undefined,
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

function combineDensityBuffers(left: Float32Array, right: Float32Array): Float32Array {
  const combined = new Float32Array(left.length);
  for (let index = 0; index < left.length; index += 1) {
    combined[index] = left[index] + right[index];
  }

  return combined;
}

function colorizeLootToCombatBuffer(
  target: Uint8ClampedArray,
  lootDensity: Float32Array,
  combatDensity: Float32Array,
  evidenceDensity: Float32Array,
  thresholdDensity: Float32Array,
  thresholdScale: number,
  evidenceScale: number,
  palette: RatioHeatmapPalette,
  options: {
    combatBaseline: number;
    lootBaseline: number;
    threshold: number;
  },
): void {
  for (let index = 0; index < lootDensity.length; index += 1) {
    const evidence = lootDensity[index] + combatDensity[index];
    if (evidence <= 0) {
      continue;
    }

    const thresholdSupport = normalizeDensityValue(thresholdDensity[index], thresholdScale);
    if (thresholdSupport < options.threshold) {
      continue;
    }

    const normalizedLoot = options.lootBaseline > 0 ? lootDensity[index] / options.lootBaseline : 0;
    const normalizedCombat = options.combatBaseline > 0 ? combatDensity[index] / options.combatBaseline : 0;
    const normalizedEvidence = normalizedLoot + normalizedCombat;
    if (normalizedEvidence <= 0) {
      continue;
    }

    const score = clamp((normalizedLoot - normalizedCombat) / normalizedEvidence, -1, 1);
    const ratioStrength = Math.pow(Math.abs(score), 0.7);
    const evidenceStrength = easeHeatmapIntensity(normalizeDensityValue(evidenceDensity[index], evidenceScale));
    if (evidenceStrength <= 0) {
      continue;
    }

    const colorStrength = clamp(evidenceStrength * ratioStrength, 0, 1);
    const color = interpolateRatioHeatmapColor(score, colorStrength, palette);
    writeOpaquePixel(target, index * 4, color);
  }
}

function interpolateRatioHeatmapColor(score: number, ratioStrength: number, palette: RatioHeatmapPalette): HeatmapColor {
  if (Math.abs(score) <= 0.001 || ratioStrength <= 0) {
    return palette.neutral;
  }

  const endpoint = score >= 0 ? palette.hot : palette.cold;
  return {
    r: Math.round(interpolate(palette.neutral.r, endpoint.r, ratioStrength)),
    g: Math.round(interpolate(palette.neutral.g, endpoint.g, ratioStrength)),
    b: Math.round(interpolate(palette.neutral.b, endpoint.b, ratioStrength)),
  };
}

function getRasterHeatmapPoints(points: ReplayHeatmapPoint[], resolution: number): RasterHeatmapPoint[] {
  return points.map((point) => ({
    event: point.event,
    centerX: clamp(Math.round((point.px / 1024) * (resolution - 1)), 0, resolution - 1),
    centerY: clamp(Math.round((point.py / 1024) * (resolution - 1)), 0, resolution - 1),
  }));
}

function colorizeDensityBuffer(
  target: Uint8ClampedArray,
  density: Float32Array,
  thresholdDensity: Float32Array,
  thresholdScale: number,
  densityScale: number,
  threshold: number,
): void {
  for (let index = 0; index < density.length; index += 1) {
    const thresholdSupport = normalizeDensityValue(thresholdDensity[index], thresholdScale);
    if (thresholdSupport < threshold) {
      continue;
    }

    const intensity = easeHeatmapIntensity(normalizeDensityValue(density[index], densityScale));
    if (intensity <= 0) {
      continue;
    }

    writeOpaquePixel(target, index * 4, getHeatmapRampColor(intensity, densityHeatmapColorStops));
  }
}

function writeOpaquePixel(target: Uint8ClampedArray, offset: number, color: HeatmapColor): void {
  target[offset] = color.r;
  target[offset + 1] = color.g;
  target[offset + 2] = color.b;
  target[offset + 3] = 255;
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

function isReplayHeatmapPointEvent(event: ReplayEvent): event is ReplayEvent & { event: ReplayHeatmapPointEventName } {
  return replayHeatmapPointEventSet.has(event.event);
}

function normalizeResolution(value: number | undefined): number {
  return Math.round(clamp(value ?? defaultHeatmapResolution, 128, 768));
}

function normalizeRadius(size: number | undefined, resolution: number): number {
  return Math.round(clamp(resolution * ((size ?? defaultHeatmapSize) / 1000), 8, resolution / 5));
}

function normalizeOpacity(value: number | undefined): number {
  const opacity = value ?? defaultHeatmapOpacity;
  return Number.isFinite(opacity) ? clamp(opacity / maxHeatmapOpacity, 0, 1) : 1;
}

function normalizeThreshold(value: number | undefined): number {
  const threshold = value ?? 5;
  return Number.isFinite(threshold) ? threshold / 100 : 0.05;
}

function normalizeDensityValue(value: number, scale: number): number {
  if (value <= 0) {
    return 0;
  }

  if (scale <= 0) {
    return 1;
  }

  return clamp(value / scale, 0, 1);
}

function easeHeatmapIntensity(value: number): number {
  return Math.pow(clamp(value, 0, 1), 0.58);
}

function getMaxDensity(density: Float32Array): number {
  let maxDensity = 0;
  for (const value of density) {
    maxDensity = Math.max(maxDensity, value);
  }

  return maxDensity;
}

function getDensityPercentile(density: Float32Array, percentile: number): number {
  const values: number[] = [];
  for (const value of density) {
    if (value > 0 && Number.isFinite(value)) {
      values.push(value);
    }
  }

  if (!values.length) {
    return 0;
  }

  values.sort((left, right) => left - right);
  const position = Math.round(clamp(percentile, 0, 1) * (values.length - 1));
  return values[position] ?? 0;
}

function getPositiveDensityMean(density: Float32Array): number {
  let totalDensity = 0;
  let activeCells = 0;

  for (const value of density) {
    if (value <= 0) {
      continue;
    }

    totalDensity += value;
    activeCells += 1;
  }

  return activeCells > 0 ? totalDensity / activeCells : 0;
}

function parseHexColor(color: string): HeatmapColor {
  const normalized = color.replace('#', '');
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function interpolateColor(
  start: HeatmapColor,
  end: HeatmapColor,
  amount: number,
): HeatmapColor {
  return {
    r: Math.round(interpolate(start.r, end.r, amount)),
    g: Math.round(interpolate(start.g, end.g, amount)),
    b: Math.round(interpolate(start.b, end.b, amount)),
  };
}

function getHeatmapRampColor(value: number, colorStops: HeatmapColorStop[]): HeatmapColor {
  const normalizedValue = clamp(value, 0, 1);
  let previousStop = colorStops[0];

  for (let index = 1; index < colorStops.length; index += 1) {
    const stop = colorStops[index];
    if (normalizedValue <= stop.position) {
      const span = stop.position - previousStop.position || 1;
      return interpolateColor(previousStop.color, stop.color, (normalizedValue - previousStop.position) / span);
    }

    previousStop = stop;
  }

  return colorStops[colorStops.length - 1].color;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function interpolate(start: number, end: number, amount: number): number {
  return start + (end - start) * amount;
}
