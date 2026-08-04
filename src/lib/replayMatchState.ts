import type { ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';

export const POSITION_EVENTS = new Set<ReplayEventName>(['Position', 'BotPosition']);
export const DEATH_EVENTS = new Set<ReplayEventName>(['Killed', 'BotKilled', 'KilledByStorm']);

export type ReplayDeathEventName = Extract<ReplayEventName, 'Killed' | 'BotKilled' | 'KilledByStorm'>;
export type ReplayEntityStatus = 'not-yet-seen' | 'active' | 'telemetry-ended' | 'killed' | 'bot-killed' | 'storm-killed';

export interface ReplayEntityState {
  status: ReplayEntityStatus;
  lastEvent?: ReplayEvent;
  lastPosition?: ReplayEvent;
  markerEvent?: ReplayEvent;
  deathEvent?: ReplayEvent & { event: ReplayDeathEventName };
  hasFutureEvent: boolean;
  isDead: boolean;
  isVisibleOnMap: boolean;
  showDeathMarker: boolean;
}

export type ReplayEntityStateMap = Record<string, ReplayEntityState>;

export function getReplayEntityState(
  match: ReplayMatch,
  playerId: string,
  currentTime: number,
  options: { deathMarkerDurationMs?: number } = {},
): ReplayEntityState {
  const playerEvents = match.events.filter((event) => event.playerId === playerId).sort(compareReplayEvents);
  const deathMarkerDurationMs = Math.max(0, Math.floor(options.deathMarkerDurationMs ?? 0));
  const eventsUntilTime = playerEvents.filter((event) => event.t <= currentTime);
  const hasFutureEvent = playerEvents.some((event) => event.t > currentTime);

  let lastEvent: ReplayEvent | undefined;
  let lastPosition: ReplayEvent | undefined;
  let deathEvent: (ReplayEvent & { event: ReplayDeathEventName }) | undefined;

  for (const event of eventsUntilTime) {
    lastEvent = event;

    if (POSITION_EVENTS.has(event.event) && (!deathEvent || compareReplayEvents(event, deathEvent) <= 0)) {
      lastPosition = event;
    }

    if (!deathEvent && isDeathEvent(event)) {
      deathEvent = event;
    }
  }

  if (!lastEvent) {
    return {
      status: 'not-yet-seen',
      hasFutureEvent,
      isDead: false,
      isVisibleOnMap: false,
      showDeathMarker: false,
    };
  }

  if (deathEvent) {
    const showDeathMarker = currentTime <= deathEvent.t + deathMarkerDurationMs;
    return {
      status: getStatusFromDeathEvent(deathEvent.event),
      lastEvent,
      lastPosition,
      markerEvent: showDeathMarker ? deathEvent : undefined,
      deathEvent,
      hasFutureEvent,
      isDead: true,
      isVisibleOnMap: showDeathMarker,
      showDeathMarker,
    };
  }

  return {
    status: hasFutureEvent ? 'active' : 'telemetry-ended',
    lastEvent,
    lastPosition,
    markerEvent: lastPosition,
    hasFutureEvent,
    isDead: false,
    isVisibleOnMap: Boolean(lastPosition),
    showDeathMarker: false,
  };
}

export function getReplayEntityStateMap(
  match: ReplayMatch,
  currentTime: number,
  options: { deathMarkerDurationMs?: number } = {},
): ReplayEntityStateMap {
  return Object.fromEntries(
    match.players.map((player) => [player.id, getReplayEntityState(match, player.id, currentTime, options)]),
  );
}

export function getPlayerPositions(
  events: ReplayEvent[],
  playerId: string,
  currentTime: number,
  options: { stopAtDeath?: boolean } = {},
): ReplayEvent[] {
  const playerEvents = events
    .filter((event) => event.playerId === playerId && event.t <= currentTime)
    .sort(compareReplayEvents);
  const deathEvent = options.stopAtDeath ? playerEvents.find(isDeathEvent) : undefined;

  return playerEvents.filter(
    (event) =>
      POSITION_EVENTS.has(event.event) &&
      (!deathEvent || compareReplayEvents(event, deathEvent) <= 0),
  );
}

export function getReplayEntityStatusLabel(status: ReplayEntityStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'telemetry-ended':
      return 'Telemetry ended';
    case 'killed':
      return 'Killed by player';
    case 'bot-killed':
      return 'Killed by bot';
    case 'storm-killed':
      return 'Killed by storm';
    case 'not-yet-seen':
    default:
      return 'Not yet seen';
  }
}

export function compareReplayEvents(a: ReplayEvent, b: ReplayEvent): number {
  return a.t - b.t || getEventSequence(a, 0) - getEventSequence(b, 0);
}

function getEventSequence(event: ReplayEvent, fallbackIndex: number): number {
  return typeof event.sequence === 'number' ? event.sequence : fallbackIndex;
}

function isDeathEvent(event: ReplayEvent): event is ReplayEvent & { event: ReplayDeathEventName } {
  return DEATH_EVENTS.has(event.event);
}

function getStatusFromDeathEvent(eventName: ReplayDeathEventName): ReplayEntityStatus {
  switch (eventName) {
    case 'Killed':
      return 'killed';
    case 'BotKilled':
      return 'bot-killed';
    case 'KilledByStorm':
      return 'storm-killed';
  }
}
