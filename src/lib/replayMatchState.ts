import type { PlayerType, ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';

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
  options: { deathMarkerWindowStartTime?: number; keepDeathMarkersVisible?: boolean } = {},
): ReplayEntityState {
  const playerEvents = match.events.filter((event) => event.playerId === playerId).sort(compareReplayEvents);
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
    const showDeathMarker = options.keepDeathMarkersVisible
      ? true
      : deathEvent.t >= (options.deathMarkerWindowStartTime ?? Number.NEGATIVE_INFINITY);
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
  options: { deathMarkerWindowStartTime?: number; keepDeathMarkersVisible?: boolean } = {},
): ReplayEntityStateMap {
  return Object.fromEntries(
    match.players.map((player) => [player.id, getReplayEntityState(match, player.id, currentTime, options)]),
  );
}

export function getReplayProgressWindowStartTime(
  match: ReplayMatch,
  currentTime: number,
  pointLimit: number,
): number {
  const normalizedLimit = Math.max(0, Math.floor(pointLimit));
  if (normalizedLimit <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  const visibleTimes = [...new Set(
    match.events
      .filter((event) => event.t <= currentTime)
      .sort(compareReplayEvents)
      .map((event) => event.t),
  )];

  if (visibleTimes.length === 0) {
    return Number.POSITIVE_INFINITY;
  }

  return visibleTimes[Math.max(0, visibleTimes.length - normalizedLimit)];
}

export function getVisibleReplayEvents(
  match: ReplayMatch,
  currentTime: number,
  pointLimit: number,
  selectedPlayerIds: Set<string>,
  selectedEvents: Set<ReplayEventName>,
  entityStates: ReplayEntityStateMap,
): ReplayEvent[] {
  const windowStartTime = getReplayProgressWindowStartTime(match, currentTime, pointLimit);

  return match.events.filter((event) => {
    const entityState = entityStates[event.playerId];

    if (
      POSITION_EVENTS.has(event.event) ||
      event.t > currentTime ||
      !selectedPlayerIds.has(event.playerId) ||
      !selectedEvents.has(event.event)
    ) {
      return false;
    }

    if (DEATH_EVENTS.has(event.event)) {
      return Boolean(entityState?.deathEvent === event && entityState.showDeathMarker);
    }

    if (entityState?.isDead) {
      return false;
    }

    return event.t >= windowStartTime;
  });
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

export function getReplayEntityStatusLabel(status: ReplayEntityStatus, playerType?: PlayerType): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'telemetry-ended':
      if (playerType === 'human') {
        return 'Unresolved exit';
      }
      if (playerType === 'bot') {
        return 'Bot tracking end';
      }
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
