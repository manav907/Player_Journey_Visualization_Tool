import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';
import { getMapStage, type MapStage, type MapViewport } from './useMapViewport';

const POSITION_EVENTS = new Set<ReplayEventName>(['Position', 'BotPosition']);
const DEATH_EVENTS = new Set<ReplayEventName>(['Killed', 'BotKilled', 'KilledByStorm']);
const EVENT_COLORS: Partial<Record<ReplayEventName, string>> = {
  Kill: '#dc2626',
  Killed: '#7f1d1d',
  BotKill: '#f59e0b',
  BotKilled: '#b45309',
  KilledByStorm: '#7c3aed',
  Loot: '#0f766e',
};
const HUMAN_MARKER_RADIUS = 7;
const BOT_MARKER_SIZE = 8;
const EVENT_MARKER_SIZE = 16;
const EVENT_MARKER_RADIUS = EVENT_MARKER_SIZE / 2;
const EVENT_MARKER_STROKE = '#f8fafc';
const EVENT_MARKER_GLYPH = '#111827';
const EVENT_MARKER_SYMBOL_SIZE = 4.25;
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
  pointLimit?: number;
  viewport?: ReplayViewport;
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
  pointLimit?: number;
  viewport?: ReplayViewport;
}

interface ReplayMarkerQueryOptions {
  match: ReplayMatch;
  currentTime: number;
  selectedPlayerIds: Set<string>;
  selectedEvents: Set<ReplayEventName>;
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

  if (options.showTrails) {
    drawTrails(ctx, options, stage, viewport);
  }

  if (options.showEvents) {
    drawEventMarkers(ctx, options, stage, viewport);
  }

  drawCurrentPlayers(ctx, options, stage, viewport);
  drawHoverTooltip(ctx, options, stage, viewport);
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
  const deadPlayerIds = getDeadPlayerIds(options.match.events, options.currentTime);

  for (const player of options.match.players) {
    if (!options.selectedPlayerIds.has(player.id) || deadPlayerIds.has(player.id)) {
      continue;
    }

    const pointLimit = getPointLimit(options.pointLimit);
    if (pointLimit <= 1) {
      continue;
    }

    const trail = limitEvents(getPlayerPositions(options.match.events, player.id, options.currentTime), pointLimit);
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
    const color = EVENT_COLORS[event.event] || '#f8fafc';

    drawEventMarker(ctx, event.event, point.x, point.y, color);
  }
}

function drawCurrentPlayers(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: MapStage,
  viewport: ReplayViewport,
): void {
  const deadPlayerIds = getDeadPlayerIds(options.match.events, options.currentTime);

  for (const player of options.match.players) {
    if (!options.selectedPlayerIds.has(player.id) || deadPlayerIds.has(player.id)) {
      continue;
    }

    const positions = getPlayerPositions(options.match.events, player.id, options.currentTime);
    const current = positions[positions.length - 1];
    if (!current) {
      continue;
    }

    const point = toStagePoint(current, stage, viewport);
    if (player.type === 'bot') {
      drawBotMarker(ctx, point.x, point.y, player.color);
    } else {
      drawHumanMarker(ctx, point.x, point.y, player.color);
    }

    if (options.showEntityLabels && options.hoveredPlayerId !== player.id) {
      drawTooltip(ctx, point.x, point.y, [player.label], false);
    }
  }
}

function drawHumanMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, HUMAN_MARKER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(x, y, 2, 0, Math.PI * 2);
  ctx.fill();
}

function drawBotMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - BOT_MARKER_SIZE);
  ctx.lineTo(x + BOT_MARKER_SIZE, y + BOT_MARKER_SIZE);
  ctx.lineTo(x - BOT_MARKER_SIZE, y + BOT_MARKER_SIZE);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - 3, y + 2);
  ctx.lineTo(x + 3, y + 2);
  ctx.stroke();
}

function drawEventMarker(ctx: CanvasRenderingContext2D, eventName: ReplayEventName, x: number, y: number, color: string): void {
  if (eventName === 'Kill') {
    drawKillMarker(ctx, x, y, color);
    return;
  }

  if (eventName === 'Killed') {
    drawKilledMarker(ctx, x, y, color);
    return;
  }

  if (eventName === 'BotKill') {
    drawBotKillMarker(ctx, x, y, color);
    return;
  }

  if (eventName === 'BotKilled') {
    drawBotKilledMarker(ctx, x, y, color);
    return;
  }

  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(x - EVENT_MARKER_SIZE / 2, y - EVENT_MARKER_SIZE / 2, EVENT_MARKER_SIZE, EVENT_MARKER_SIZE);
  ctx.fill();
  ctx.stroke();
}

function drawKillMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  drawSquareEventBadge(ctx, x, y, color);
  drawMarkerPlus(ctx, x, y, EVENT_MARKER_SYMBOL_SIZE);
}

function drawKilledMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  drawCircleEventBadge(ctx, x, y, color);
  drawMarkerX(ctx, x, y, EVENT_MARKER_SYMBOL_SIZE);
}

function drawBotKillMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  drawTriangleEventBadge(ctx, x, y, color);
  drawMarkerPlus(ctx, x, y + 2, EVENT_MARKER_SYMBOL_SIZE - 0.5);
}

function drawBotKilledMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  drawTriangleEventBadge(ctx, x, y, color);
  drawMarkerX(ctx, x, y + 2, EVENT_MARKER_SYMBOL_SIZE - 0.5);
}

function drawSquareEventBadge(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = EVENT_MARKER_STROKE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(
    x - EVENT_MARKER_SIZE / 2,
    y - EVENT_MARKER_SIZE / 2,
    EVENT_MARKER_SIZE,
    EVENT_MARKER_SIZE,
    3,
  );
  ctx.fill();
  ctx.stroke();
}

function drawCircleEventBadge(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = EVENT_MARKER_STROKE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, EVENT_MARKER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawTriangleEventBadge(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = EVENT_MARKER_STROKE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - EVENT_MARKER_RADIUS);
  ctx.lineTo(x + EVENT_MARKER_RADIUS, y + EVENT_MARKER_RADIUS);
  ctx.lineTo(x - EVENT_MARKER_RADIUS, y + EVENT_MARKER_RADIUS);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawMarkerPlus(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  drawGlyphStroke(ctx);
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
  resetGlyphStroke(ctx);
}

function drawMarkerX(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  drawGlyphStroke(ctx);
  ctx.beginPath();
  ctx.moveTo(x - size, y - size);
  ctx.lineTo(x + size, y + size);
  ctx.moveTo(x + size, y - size);
  ctx.lineTo(x - size, y + size);
  ctx.stroke();
  resetGlyphStroke(ctx);
}

function resetGlyphStroke(ctx: CanvasRenderingContext2D): void {
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

function drawGlyphStroke(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = EVENT_MARKER_GLYPH;
  ctx.lineWidth = 2.25;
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

  const deadPlayerIds = getDeadPlayerIds(options.match.events, options.currentTime);
  if (deadPlayerIds.has(options.hoveredPlayerId)) {
    return;
  }

  const player = options.match.players.find((item) => item.id === options.hoveredPlayerId);
  if (!player || !options.selectedPlayerIds.has(player.id)) {
    return;
  }

  const positions = getPlayerPositions(options.match.events, player.id, options.currentTime);
  const current = positions[positions.length - 1];
  if (!current) {
    return;
  }

  const point = toStagePoint(current, stage, viewport);
  const stats = getEntityStats(options, player.id);
  drawTooltip(ctx, point.x, point.y, [player.label, `Kills ${stats.kills} | Loot ${stats.loot}`]);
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

function getPlayerPositions(events: ReplayEvent[], playerId: string, currentTime: number): ReplayEvent[] {
  return events
    .filter((event) => event.playerId === playerId && POSITION_EVENTS.has(event.event) && event.t <= currentTime)
    .sort(compareReplayEvents);
}

function getDeadPlayerIds(events: ReplayEvent[], currentTime: number): Set<string> {
  const deadPlayerIds = new Set<string>();

  for (const event of events) {
    if (event.t <= currentTime && DEATH_EVENTS.has(event.event)) {
      deadPlayerIds.add(event.playerId);
    }
  }

  return deadPlayerIds;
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

    const trail = limitEvents(getPlayerPositions(options.match.events, player.id, options.currentTime), pointLimit);
    if (trail.length) {
      trailStartByPlayer.set(player.id, trail[0]);
    }
  }

  return trailStartByPlayer;
}

function getVisibleMarkerEvents(options: ReplayMarkerQueryOptions): ReplayEvent[] {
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
  if (DEATH_EVENTS.has(event.event)) {
    return true;
  }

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
  const deadPlayerIds = getDeadPlayerIds(options.match.events, options.currentTime);

  for (let index = options.match.players.length - 1; index >= 0; index -= 1) {
    const player = options.match.players[index];
    if (!options.selectedPlayerIds.has(player.id) || deadPlayerIds.has(player.id)) {
      continue;
    }

    const positions = getPlayerPositions(options.match.events, player.id, options.currentTime);
    const current = positions[positions.length - 1];
    if (!current) {
      continue;
    }

    const point = toStagePoint(current, stage, viewport);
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

function getEventSequence(event: ReplayEvent, fallbackIndex: number): number {
  return typeof event.sequence === 'number' ? event.sequence : fallbackIndex;
}

function compareReplayEvents(a: ReplayEvent, b: ReplayEvent): number {
  return a.t - b.t || getEventSequence(a, 0) - getEventSequence(b, 0);
}
