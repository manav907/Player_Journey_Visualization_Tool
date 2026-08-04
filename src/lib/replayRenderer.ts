import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';
import {
  getReplayEntityIcon,
  getReplayEventIcon,
  REPLAY_ICON_TOKENS,
  type ReplayIconGlyph,
  type ReplayIconShape,
  type ReplayIconSpec,
} from './replayIconStyles';
import { drawReplayHeatmap, type ReplayHeatmapPoint } from './replayHeatmap';
import {
  compareReplayEvents,
  DEATH_EVENTS,
  getPlayerPositions,
  POSITION_EVENTS,
  getReplayEntityStateMap,
  getReplayEntityStatusLabel,
  type ReplayEntityStateMap,
} from './replayMatchState';
import { getMapStage, type MapStage, type MapViewport } from './useMapViewport';
const ENTITY_HIT_RADIUS = 14;
const EVENT_HIT_RADIUS = 14;

export interface ReplayDrawOptions {
  canvas: HTMLCanvasElement;
  mapImage?: HTMLImageElement;
  match: ReplayMatch;
  currentTime: number;
  selectedPlayerIds: Set<string>;
  selectedEvents: Set<ReplayEventName>;
  showEvents: boolean;
  showTrails: boolean;
  showEntityLabels?: boolean;
  hoveredPlayerId?: string;
  hoveredEvent?: ReplayEvent;
  entityStats?: Record<string, ReplayEntityStats>;
  entityStates?: ReplayEntityStateMap;
  pointLimit?: number;
  viewport?: ReplayViewport;
  viewMode?: 'replay' | 'heatmap';
  heatmapPoints?: ReplayHeatmapPoint[];
  heatmapSize?: number;
  heatmapBrightness?: number;
}

export interface ReplayEntityStats {
  kills: number;
  loot: number;
}

export type ReplayInteractionTarget =
  | {
      type: 'entity';
      playerId: string;
    }
  | {
      type: 'event';
      playerId: string;
      event: ReplayEvent;
    };

export interface ReplayHitTestOptions {
  canvas: HTMLCanvasElement;
  match: ReplayMatch;
  currentTime: number;
  selectedPlayerIds: Set<string>;
  selectedEvents: Set<ReplayEventName>;
  showEvents: boolean;
  point: { x: number; y: number };
  entityStates?: ReplayEntityStateMap;
  pointLimit?: number;
  viewport?: ReplayViewport;
}

interface ReplayMarkerQueryOptions {
  match: ReplayMatch;
  currentTime: number;
  selectedPlayerIds: Set<string>;
  selectedEvents: Set<ReplayEventName>;
  entityStates?: ReplayEntityStateMap;
  pointLimit?: number;
}

export type ReplayViewport = MapViewport;

export function drawReplay(options: ReplayDrawOptions): void {
  const canvas = options.canvas;
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(360, Math.floor(rect.width));
  const height = Math.max(360, Math.floor(rect.height));
  const dpr = window.devicePixelRatio || 1;

  if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const stage = getReplayStage(canvas);

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(stage.left, stage.top, stage.side, stage.side);
  ctx.clip();

  const viewport = normalizeViewport(options.viewport);
  const mapArea = getMapArea(stage, viewport);

  drawMap(ctx, options.mapImage, mapArea);

  if (options.viewMode === 'heatmap') {
    drawReplayHeatmap(ctx, mapArea, options.heatmapPoints ?? [], {
      size: options.heatmapSize,
      brightness: options.heatmapBrightness,
    });
  } else {
    if (options.showTrails) {
      drawTrails(ctx, options, stage, viewport);
    }

    if (options.showEvents) {
      drawEventMarkers(ctx, options, stage, viewport);
    }

    drawCurrentPlayers(ctx, options, stage, viewport);
    drawHoverTooltip(ctx, options, stage, viewport);
  }
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(stage.left, stage.top, stage.side, stage.side);
}

export function getReplayInteractionTarget(options: ReplayHitTestOptions): ReplayInteractionTarget | undefined {
  const stage = getReplayStage(options.canvas);
  const viewport = normalizeViewport(options.viewport);
  const eventTarget = getEventMarkerTarget(options, stage, viewport);
  if (eventTarget) {
    return eventTarget;
  }

  return getEntityTarget(options, stage, viewport);
}

function drawMap(
  ctx: CanvasRenderingContext2D,
  mapImage: HTMLImageElement | undefined,
  stage: MapStage,
): void {
  if (mapImage?.complete && mapImage.naturalWidth > 0) {
    ctx.drawImage(mapImage, stage.left, stage.top, stage.side, stage.side);
  } else {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(stage.left, stage.top, stage.side, stage.side);
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
  ctx.fillRect(stage.left, stage.top, stage.side, stage.side);

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i += 1) {
    const p = stage.left + (stage.side / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, stage.top);
    ctx.lineTo(p, stage.top + stage.side);
    ctx.stroke();

    const q = stage.top + (stage.side / 4) * i;
    ctx.beginPath();
    ctx.moveTo(stage.left, q);
    ctx.lineTo(stage.left + stage.side, q);
    ctx.stroke();
  }
}

function drawTrails(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): void {
  const entityStates = getEntityStates(options);

  for (const player of options.match.players) {
    const entityState = entityStates[player.id];
    if (!options.selectedPlayerIds.has(player.id) || entityState?.isDead) {
      continue;
    }

    const pointLimit = getPointLimit(options.pointLimit);
    if (pointLimit <= 1) {
      continue;
    }

    const trail = limitEvents(
      getPlayerPositions(options.match.events, player.id, options.currentTime, { stopAtDeath: true }),
      pointLimit,
    );
    if (trail.length < 2) {
      continue;
    }

    ctx.strokeStyle = player.color;
    ctx.globalAlpha = 0.66;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();

    trail.forEach((event, index) => {
      const point = toStagePoint(event, stage, viewport);
      if (index === 0) {
        ctx.moveTo(point.x, point.y);
      } else {
        ctx.lineTo(point.x, point.y);
      }
    });

    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawEventMarkers(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): void {
  for (const event of getVisibleMarkerEvents(options)) {
    const point = toStagePoint(event, stage, viewport);

    drawReplayIcon(ctx, getReplayEventIcon(event.event), point.x, point.y);
  }
}

function drawCurrentPlayers(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): void {
  const entityStates = getEntityStates(options);

  for (const player of options.match.players) {
    const entityState = entityStates[player.id];
    if (
      !options.selectedPlayerIds.has(player.id) ||
      !entityState?.isVisibleOnMap ||
      !entityState.markerEvent ||
      (entityState.deathEvent && !options.selectedEvents.has(entityState.deathEvent.event))
    ) {
      continue;
    }

    const point = toStagePoint(entityState.markerEvent, stage, viewport);
    const icon = entityState.deathEvent
      ? getReplayEventIcon(entityState.deathEvent.event)
      : getReplayEntityIcon(player.type, player.color);
    drawReplayIcon(ctx, icon, point.x, point.y);

    if (options.showEntityLabels && options.hoveredPlayerId !== player.id) {
      drawTooltip(ctx, point.x, point.y, [player.label], false);
    }
  }
}

function drawReplayIcon(ctx: CanvasRenderingContext2D, icon: ReplayIconSpec, x: number, y: number): void {
  drawReplayIconShape(ctx, icon.shape, x, y, icon.color);
  if (icon.glyph) {
    drawReplayIconGlyph(ctx, icon.glyph, x, icon.shape === 'triangle' ? y + 2 : y);
  }
}

function drawReplayIconShape(
  ctx: CanvasRenderingContext2D,
  shape: ReplayIconShape,
  x: number,
  y: number,
  color: string,
): void {
  const size = REPLAY_ICON_TOKENS.size;
  const radius = size / 2;
  ctx.fillStyle = color;
  ctx.strokeStyle = REPLAY_ICON_TOKENS.strokeColor;
  ctx.lineWidth = REPLAY_ICON_TOKENS.strokeWidth;
  ctx.beginPath();

  if (shape === 'circle') {
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  } else if (shape === 'triangle') {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y + radius);
    ctx.lineTo(x - radius, y + radius);
    ctx.closePath();
  } else if (shape === 'diamond') {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
  } else {
    ctx.roundRect(
      x - size / 2,
      y - size / 2,
      size,
      size,
      REPLAY_ICON_TOKENS.squareRadius,
    );
  }

  ctx.fill();
  ctx.stroke();
}

function drawReplayIconGlyph(ctx: CanvasRenderingContext2D, glyph: ReplayIconGlyph, x: number, y: number): void {
  const size = REPLAY_ICON_TOKENS.glyphSize;
  drawGlyphStroke(ctx);
  ctx.beginPath();

  if (glyph === 'plus') {
    ctx.moveTo(x - size, y);
    ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size);
    ctx.lineTo(x, y + size);
  } else {
    ctx.moveTo(x - size, y - size);
    ctx.lineTo(x + size, y + size);
    ctx.moveTo(x + size, y - size);
    ctx.lineTo(x - size, y + size);
  }

  ctx.stroke();
  resetGlyphStroke(ctx);
}

function resetGlyphStroke(ctx: CanvasRenderingContext2D): void {
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

function drawGlyphStroke(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = REPLAY_ICON_TOKENS.glyphColor;
  ctx.lineWidth = REPLAY_ICON_TOKENS.glyphLineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function drawHoverTooltip(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): void {
  if (options.hoveredEvent) {
    if (!getVisibleMarkerEvents(options).includes(options.hoveredEvent)) {
      return;
    }

    const point = toStagePoint(options.hoveredEvent, stage, viewport);
    const player = options.match.players.find((item) => item.id === options.hoveredEvent?.playerId);
    const stats = getEntityStats(options, options.hoveredEvent.playerId);
    drawTooltip(ctx, point.x, point.y, [
      String(options.hoveredEvent.event),
      player?.label ?? options.hoveredEvent.playerId,
      `Kills ${stats.kills} | Loot ${stats.loot}`,
    ]);
    return;
  }

  if (!options.hoveredPlayerId) {
    return;
  }

  const entityStates = getEntityStates(options);
  const entityState = entityStates[options.hoveredPlayerId];
  const player = options.match.players.find((item) => item.id === options.hoveredPlayerId);
  if (!player || !options.selectedPlayerIds.has(player.id)) {
    return;
  }

  if (
    !entityState?.isVisibleOnMap ||
    !entityState.markerEvent ||
    (entityState.deathEvent && !options.selectedEvents.has(entityState.deathEvent.event))
  ) {
    return;
  }

  const point = toStagePoint(entityState.markerEvent, stage, viewport);
  const stats = getEntityStats(options, player.id);
  drawTooltip(ctx, point.x, point.y, [
    player.label,
    getReplayEntityStatusLabel(entityState.status),
    `Kills ${stats.kills} | Loot ${stats.loot}`,
  ]);
}

function drawTooltip(
  ctx: CanvasRenderingContext2D,
  anchorX: number,
  anchorY: number,
  lines: string[],
  emphasized = true,
): void {
  if (lines.length === 0) {
    return;
  }

  const fonts = lines.map((_, index) =>
    index === 0 && emphasized ? '700 12px Inter, system-ui, sans-serif' : '12px Inter, system-ui, sans-serif',
  );
  const lineHeight = 15;
  const paddingX = 8;
  const paddingY = 6;

  let maxWidth = 0;
  lines.forEach((line, index) => {
    ctx.font = fonts[index];
    maxWidth = Math.max(maxWidth, ctx.measureText(line).width);
  });

  const width = Math.ceil(maxWidth + paddingX * 2);
  const height = paddingY * 2 + lineHeight * lines.length;
  const canvasSize = getCanvasCssSize(ctx.canvas);
  let left = anchorX + 14;
  let top = anchorY - height - 12;

  if (left + width > canvasSize.width - 4) {
    left = anchorX - width - 14;
  }

  if (top < 4) {
    top = anchorY + 14;
  }

  left = Math.max(4, Math.min(left, canvasSize.width - width - 4));
  top = Math.max(4, Math.min(top, canvasSize.height - height - 4));

  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(left, top, width, height, 6);
  ctx.fill();
  ctx.stroke();

  ctx.textBaseline = 'top';
  lines.forEach((line, index) => {
    ctx.font = fonts[index];
    ctx.fillStyle = index === 0 ? '#ffffff' : '#cbd5e1';
    ctx.fillText(line, left + paddingX, top + paddingY + index * lineHeight);
  });
}

function getEntityStats(options: ReplayDrawOptions, playerId: string): ReplayEntityStats {
  return options.entityStats?.[playerId] ?? { kills: 0, loot: 0 };
}

function toStagePoint(
  event: ReplayEvent,
  stage: MapStage,
  viewport: ReplayViewport,
): { x: number; y: number } {
  return {
    x: stage.left + viewport.offsetX + (event.px / 1024) * stage.side * viewport.scale,
    y: stage.top + viewport.offsetY + (event.py / 1024) * stage.side * viewport.scale,
  };
}

function normalizeViewport(viewport: ReplayViewport | undefined): ReplayViewport {
  return {
    scale: viewport?.scale ?? 1,
    offsetX: viewport?.offsetX ?? 0,
    offsetY: viewport?.offsetY ?? 0,
  };
}

function getMapArea(
  stage: MapStage,
  viewport: ReplayViewport,
): { left: number; top: number; side: number } {
  return {
    left: stage.left + viewport.offsetX,
    top: stage.top + viewport.offsetY,
    side: stage.side * viewport.scale,
  };
}

function limitEvents<T>(events: T[], limit: number): T[] {
  if (!Number.isFinite(limit)) {
    return events;
  }

  return events.slice(-limit);
}

function getPointLimit(limit: number | undefined): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) {
    return Number.POSITIVE_INFINITY;
  }

  return Math.max(0, Math.floor(limit));
}

function getTrailStartByPlayer(options: ReplayMarkerQueryOptions): Map<string, ReplayEvent> {
  const trailStartByPlayer = new Map<string, ReplayEvent>();
  const pointLimit = getPointLimit(options.pointLimit);
  if (pointLimit <= 0) {
    return trailStartByPlayer;
  }

  for (const player of options.match.players) {
    if (!options.selectedPlayerIds.has(player.id)) {
      continue;
    }

    const trail = limitEvents(
      getPlayerPositions(options.match.events, player.id, options.currentTime, { stopAtDeath: true }),
      pointLimit,
    );
    if (trail.length) {
      trailStartByPlayer.set(player.id, trail[0]);
    }
  }

  return trailStartByPlayer;
}

function getVisibleMarkerEvents(options: ReplayMarkerQueryOptions): ReplayEvent[] {
  const entityStates = options.entityStates ?? getReplayEntityStateMap(options.match, options.currentTime);
  const playersById = new Map(options.match.players.map((player) => [player.id, player]));
  const trailStartByPlayer = getTrailStartByPlayer(options);
  const pointLimit = getPointLimit(options.pointLimit);

  return options.match.events.filter((event) => {
    const player = playersById.get(event.playerId);
    if (!player) {
      return false;
    }

    return (
      !POSITION_EVENTS.has(event.event) &&
      !DEATH_EVENTS.has(event.event) &&
      event.t <= options.currentTime &&
      options.selectedPlayerIds.has(event.playerId) &&
      options.selectedEvents.has(event.event) &&
      isVisibleEventMarker(event, trailStartByPlayer.get(event.playerId), pointLimit)
    );
  });
}

function isInsideTrailWindow(event: ReplayEvent, trailStart: ReplayEvent | undefined, limit: number): boolean {
  if (limit <= 0) {
    return false;
  }

  if (!Number.isFinite(limit)) {
    return true;
  }

  return trailStart ? event.t >= trailStart.t : false;
}

function isVisibleEventMarker(event: ReplayEvent, trailStart: ReplayEvent | undefined, limit: number): boolean {
  return isInsideTrailWindow(event, trailStart, limit);
}

function getEventMarkerTarget(
  options: ReplayHitTestOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): ReplayInteractionTarget | undefined {
  if (!options.showEvents) {
    return undefined;
  }

  const events = getVisibleMarkerEvents(options);
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    const point = toStagePoint(event, stage, viewport);
    if (distance(options.point, point) <= EVENT_HIT_RADIUS) {
      return { type: 'event', playerId: event.playerId, event };
    }
  }

  return undefined;
}

function getEntityTarget(
  options: ReplayHitTestOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): ReplayInteractionTarget | undefined {
  const entityStates = getEntityStates(options);

  for (let index = options.match.players.length - 1; index >= 0; index -= 1) {
    const player = options.match.players[index];
    const entityState = entityStates[player.id];
    if (
      !options.selectedPlayerIds.has(player.id) ||
      !entityState?.isVisibleOnMap ||
      !entityState.markerEvent ||
      (entityState.deathEvent && !options.selectedEvents.has(entityState.deathEvent.event))
    ) {
      continue;
    }

    const point = toStagePoint(entityState.markerEvent, stage, viewport);
    if (distance(options.point, point) <= ENTITY_HIT_RADIUS) {
      return { type: 'entity', playerId: player.id };
    }
  }

  return undefined;
}

function getReplayStage(canvas: HTMLCanvasElement): MapStage {
  return getMapStage(canvas, { padding: 18, minSide: 280 });
}

function getCanvasCssSize(canvas: HTMLCanvasElement): { width: number; height: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    width: Math.max(360, Math.floor(rect.width)),
    height: Math.max(360, Math.floor(rect.height)),
  };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getEntityStates(options: Pick<ReplayDrawOptions | ReplayHitTestOptions, 'match' | 'currentTime' | 'entityStates'>) {
  return options.entityStates ?? getReplayEntityStateMap(options.match, options.currentTime);
}
