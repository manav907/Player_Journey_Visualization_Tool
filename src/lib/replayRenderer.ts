import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';
import type { MapViewport } from './useMapViewport';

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
const EVENT_MARKER_SIZE = 12;

export interface ReplayDrawOptions {
  canvas: HTMLCanvasElement;
  mapImage?: HTMLImageElement;
  match: ReplayMatch;
  currentTime: number;
  selectedPlayerIds: Set<string>;
  selectedEvents: Set<ReplayEventName>;
  showEvents: boolean;
  showTrails: boolean;
  pointLimit?: number;
  viewport?: ReplayViewport;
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

  const padding = 18;
  const side = Math.max(280, Math.min(width, height) - padding * 2);
  const left = (width - side) / 2;
  const top = (height - side) / 2;
  const stage = { left, top, side };

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, side, side);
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
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(left, top, side, side);
}

function drawMap(
  ctx: CanvasRenderingContext2D,
  mapImage: HTMLImageElement | undefined,
  stage: { left: number; top: number; side: number },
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
  stage: { left: number; top: number; side: number },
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
  stage: { left: number; top: number; side: number },
  viewport: ReplayViewport,
): void {
  const playersById = new Map(options.match.players.map((player) => [player.id, player]));
  const trailStartByPlayer = getTrailStartByPlayer(options);
  const markers = options.match.events
    .map((event) => ({ event }))
    .filter(({ event }) => {
      const player = playersById.get(event.playerId);
      if (!player) {
        return false;
      }

      const pointLimit = getPointLimit(options.pointLimit);
      return (
        !POSITION_EVENTS.has(event.event) &&
        event.t <= options.currentTime &&
        options.selectedPlayerIds.has(event.playerId) &&
        options.selectedEvents.has(event.event) &&
        isVisibleEventMarker(event, trailStartByPlayer.get(event.playerId), pointLimit)
      );
    });

  for (const { event } of markers) {
    const point = toStagePoint(event, stage, viewport);
    const color = EVENT_COLORS[event.event] || '#f8fafc';

    drawEventMarker(ctx, event.event, point.x, point.y, color);
  }
}

function drawCurrentPlayers(
  ctx: CanvasRenderingContext2D,
  options: ReplayDrawOptions,
  stage: { left: number; top: number; side: number },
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

    ctx.font = '12px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    const labelWidth = ctx.measureText(player.label).width + 12;
    ctx.fillRect(point.x + 10, point.y - 10, labelWidth, 20);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(player.label, point.x + 16, point.y);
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
  if (eventName === 'Killed') {
    drawKilledMarker(ctx, x, y, color);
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

function drawKilledMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, HUMAN_MARKER_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  drawMarkerX(ctx, x, y, 4.5);
}

function drawBotKilledMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y - BOT_MARKER_SIZE);
  ctx.lineTo(x + BOT_MARKER_SIZE, y + BOT_MARKER_SIZE);
  ctx.lineTo(x - BOT_MARKER_SIZE, y + BOT_MARKER_SIZE);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawMarkerX(ctx, x, y + 2, 4);
}

function drawMarkerX(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - size, y - size);
  ctx.lineTo(x + size, y + size);
  ctx.moveTo(x + size, y - size);
  ctx.lineTo(x - size, y + size);
  ctx.stroke();
  ctx.lineCap = 'butt';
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
  stage: { left: number; top: number; side: number },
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
  stage: { left: number; top: number; side: number },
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

function getTrailStartByPlayer(options: ReplayDrawOptions): Map<string, ReplayEvent> {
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

function getEventSequence(event: ReplayEvent, fallbackIndex: number): number {
  return typeof event.sequence === 'number' ? event.sequence : fallbackIndex;
}

function compareReplayEvents(a: ReplayEvent, b: ReplayEvent): number {
  return a.t - b.t || getEventSequence(a, 0) - getEventSequence(b, 0);
}
