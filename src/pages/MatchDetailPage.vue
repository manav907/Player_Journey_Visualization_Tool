<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  CaretBottom,
  CaretLeft,
  CaretRight,
  CaretTop,
  InfoFilled,
  RefreshLeft,
  Switch,
  VideoPause,
  VideoPlay,
} from '@element-plus/icons-vue';
import {
  createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useVueTable,
  type SortingFn,
  type SortingState,
} from '@tanstack/vue-table';
import ReplayIcon from '../components/ReplayIcon.vue';
import ReplayEventHelpTooltip from '../components/ReplayEventHelpTooltip.vue';
import { getReplayEventFeedDetail, getReplayEventFeedTitle } from '../lib/replayEventHelp';
import {
  REPLAY_HEATMAP_FILTERS,
  defaultHeatmapOpacity,
  formatHeatmapOpacityLabel,
  getReplayHeatmapFilterColor,
  getReplayHeatmapFilterEvents,
  getReplayHeatmapFilterIconEvent,
  getReplayHeatmapFilterLabel,
  getReplayHeatmapFilterPlayerType,
  getReplayHeatmapPoints,
  heatmapControlHelpText,
  isReplayHeatmapEventName,
  isReplayLootToCombatFilter,
  maxHeatmapOpacity,
  type ReplayHeatmapFilterName,
} from '../lib/replayHeatmap';
import {
  compareReplayEvents,
  DEATH_EVENTS,
  getVisibleReplayEvents,
  POSITION_EVENTS,
  getReplayProgressWindowStartTime,
  getReplayEntityStateMap,
  getReplayEntityStatusLabel,
  type ReplayEntityStatus,
} from '../lib/replayMatchState';
import {
  drawReplay,
  getReplayInteractionTarget,
  type ReplayEntityStats,
  type ReplayInteractionTarget,
} from '../lib/replayRenderer';
import { REPLAY_EVENT_ICON_NAMES, type ReplayIconEventName } from '../lib/replayIconStyles';
import { useHeatmapEventQuickToggle } from '../lib/useHeatmapEventQuickToggle';
import { useMapCoordinateHud } from '../lib/useMapCoordinateHud';
import { useMapViewport } from '../lib/useMapViewport';
import { useMapZoomHud } from '../lib/useMapZoomHud';
import { useReplayDataset } from '../lib/useReplayDataset';
import {
  formatPreciseReplayDuration,
  formatReplayClock,
  getAssumedExtractionCountdownMs,
  getAssumedFullMatchDurationMs,
  getReplayCoverageLabel,
  getReplayEventOrdinal,
  getReplayPresentationDurationMs,
  getReplayRawTimestampSpanMs,
  getReplayTimeBasisLabel,
} from '../lib/replayPlayback';
import type { MapId, ReplayEvent, ReplayEventName, ReplayMatch, ReplayPlayer } from '../types/replay';

const mapSources: Record<MapId, string> = {
  AmbroseValley: new URL('../assets/minimaps/AmbroseValley_Minimap.png', import.meta.url).href,
  GrandRift: new URL('../assets/minimaps/GrandRift_Minimap.png', import.meta.url).href,
  Lockdown: new URL('../assets/minimaps/Lockdown_Minimap.jpg', import.meta.url).href,
};

const eventFilters: ReplayIconEventName[] = [...REPLAY_EVENT_ICON_NAMES];
const heatmapEventFilters = REPLAY_HEATMAP_FILTERS;
const defaultReplayPointLimit = 50;
const maxReplayPointLimit = 125;
const viewModeOptions = [
  { label: 'Replay', value: 'replay' },
  { label: 'Heatmap', value: 'heatmap' },
] as const;
type ScoreboardSortColumn = 'liveScore' | 'finalScore';
type ScoreSortDirection = 'asc' | 'desc';

const route = useRoute();
const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedPlayers = ref<string[]>([]);
const selectedReplayEvents = ref<ReplayEventName[]>([...eventFilters]);
const openDisplaySections = ref(['display-events']);
const openPlayerSections = ref(['players']);
const currentTime = ref(0);
const playbackSpeed = ref(1);
const isPlaying = ref(false);
const showHumans = ref(true);
const showBots = ref(true);
const hideDeadAfterDelay = ref(true);
const showTrails = ref(true);
const showEvents = ref(true);
const showEntityLabels = ref(false);
const replayPointLimit = ref(defaultReplayPointLimit);
const viewMode = ref<(typeof viewModeOptions)[number]['value']>('replay');
const {
  selectedHeatmapEvent,
  canQuickToggleHeatmapEvent,
  quickToggleHeatmapLabel,
  selectHeatmapEvent,
  togglePreviousHeatmapEvent,
} = useHeatmapEventQuickToggle({
  enabled: () => viewMode.value === 'heatmap',
});
const selectedEvents = computed<ReplayEventName[]>({
  get: () =>
    viewMode.value === 'heatmap' ? getReplayHeatmapFilterEvents(selectedHeatmapEvent.value) : selectedReplayEvents.value,
  set: (value) => {
    if (viewMode.value === 'heatmap') {
      const nextEvent = value.find(isReplayHeatmapEventName);
      selectedHeatmapEvent.value = nextEvent ?? selectedHeatmapEvent.value;
    } else {
      selectedReplayEvents.value = value;
    }
  },
});
const heatmapSize = ref(28);
const heatmapOpacity = ref(defaultHeatmapOpacity);
const heatmapThreshold = ref(5);
const heatmapSizeSliderValue = computed({
  get: () => clampFinite(heatmapSize.value, 8, 50),
  set: (value: number) => {
    heatmapSize.value = value;
  },
});
const heatmapOpacitySliderValue = computed({
  get: () => clampFinite(heatmapOpacity.value, 0, maxHeatmapOpacity),
  set: (value: number) => {
    heatmapOpacity.value = value;
  },
});
const heatmapThresholdSliderValue = computed({
  get: () => clampFinite(heatmapThreshold.value, 0, 100),
  set: (value: number) => {
    heatmapThreshold.value = value;
  },
});
const hoveredReplayTarget = ref<ReplayInteractionTarget | undefined>();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const mapImage = ref<HTMLImageElement | undefined>();

let animationFrame = 0;
let renderFrame = 0;
let lastTick = 0;
let resizeObserver: ResizeObserver | undefined;
let pointerStartPoint: { x: number; y: number } | undefined;
let didDragPointer = false;
let eventFeedScrollFrame = 0;
let eventFeedScrollRequestId = 0;
const eventFeedRowElements = new Map<string, HTMLElement>();

const { zoomHud, zoomHudStyle, showZoomHud } = useMapZoomHud({ canvasRef });

const {
  viewport: mapViewport,
  isPanning,
  resetViewport: resetMapViewport,
  handleResize: handleStageResize,
  handleWheel: handleCanvasWheel,
  handlePointerDown: handleCanvasPointerDown,
  handlePointerMove: handleCanvasPointerMove,
  handlePointerEnd: handleCanvasPointerEnd,
  clearPointerState,
} = useMapViewport({
  canvasRef,
  onChange: renderCanvas,
  onZoom: showZoomHud,
  padding: 18,
  minSide: 280,
});
const {
  coordinateHud,
  coordinateHudLabel,
  coordinateHudStyle,
  updateCoordinateHud,
  hideCoordinateHud,
} = useMapCoordinateHud({
  canvasRef,
  viewport: mapViewport,
  padding: 18,
  minSide: 280,
});

const matchId = computed(() => String(route.params.matchId ?? ''));
const currentMatch = computed(() => matches.value.find((match) => match.id === matchId.value));
const playerCount = computed(
  () => currentMatch.value?.playerCount ?? currentMatch.value?.players.filter((player) => player.type === 'human').length ?? 0,
);
const botCount = computed(
  () => currentMatch.value?.botCount ?? currentMatch.value?.players.filter((player) => player.type === 'bot').length ?? 0,
);
const fileCount = computed(() => currentMatch.value?.source?.fileCount ?? currentMatch.value?.players.length ?? 0);
const referencedFiles = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  if (match.source?.files?.length) {
    return match.source.files;
  }

  if (match.source?.folders.length) {
    return match.source.folders;
  }

  return match.date ? [match.date] : [];
});
const presentationDurationMs = computed(() =>
  currentMatch.value ? getReplayPresentationDurationMs(currentMatch.value) : 0,
);
const rawDurationMs = computed(() => (currentMatch.value ? getReplayRawTimestampSpanMs(currentMatch.value) : 0));
const assumedMatchDurationMs = computed(() => getAssumedFullMatchDurationMs(currentMatch.value));
const assumedExtractionMs = computed(() => getAssumedExtractionCountdownMs(currentMatch.value));
const replayTimeBasisLabel = computed(() => getReplayTimeBasisLabel(currentMatch.value));
const replayCoverageLabel = computed(() => getReplayCoverageLabel(currentMatch.value));

const visiblePlayers = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  return match.players.filter((player) => (player.type === 'human' ? showHumans.value : showBots.value));
});

const selectedPlayerSet = computed(() => {
  const visibleIds = new Set(visiblePlayers.value.map((player) => player.id));
  return new Set(selectedPlayers.value.filter((id) => visibleIds.has(id)));
});

const selectedEventSet = computed(() => new Set(selectedEvents.value));
const replayWindowStartTime = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return Number.POSITIVE_INFINITY;
  }

  return getReplayProgressWindowStartTime(match, currentTime.value, replayPointLimit.value);
});
const hoveredPlayerId = computed(() => hoveredReplayTarget.value?.playerId);
const hoveredEvent = computed(() =>
  hoveredReplayTarget.value?.type === 'event' ? hoveredReplayTarget.value.event : undefined,
);
const isEventTargetHovered = computed(() => {
  const target = hoveredReplayTarget.value;
  return target?.type === 'event' && isReplayTargetVisible(target);
});

interface EventFeedEntry {
  id: string;
  event: ReplayEvent;
  eventOrdinal: number;
  iconEventName: ReplayIconEventName;
  title: string;
  detail: string;
}

interface EntityRow {
  player: ReplayPlayer;
  liveStats: ReplayEntityStats;
  finalStats: ReplayEntityStats;
  status: ReplayEntityStatus;
  statusLabel: string;
  deathIconEventName?: ReplayIconEventName;
}

const entityStats = computed<Record<string, ReplayEntityStats>>(() => {
  const match = currentMatch.value;
  return match ? getEntityStats(match, currentTime.value) : {};
});

const finalEntityStats = computed<Record<string, ReplayEntityStats>>(() => {
  const match = currentMatch.value;
  return match ? getEntityStats(match) : {};
});

const visibleReplayEvents = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  return getVisibleReplayEvents(
    match,
    currentTime.value,
    replayPointLimit.value,
    selectedPlayerSet.value,
    selectedEventSet.value,
    entityStates.value,
  );
});

const eventFeed = computed<EventFeedEntry[]>(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  const playersById = new Map(match.players.map((player) => [player.id, player]));

  return match.events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) =>
      !POSITION_EVENTS.has(event.event) &&
      selectedPlayerSet.value.has(event.playerId) &&
      selectedEventSet.value.has(event.event),
    )
    .sort((left, right) => compareReplayEvents(left.event, right.event) || left.index - right.index)
    .map(({ event, index }) => {
      const iconEventName = asReplayIconEventName(event.event);
      const actor = playersById.get(event.playerId);
      const actorLabel = actor?.label ?? event.playerId;
      const actorType = actor?.type ?? 'human';
      return {
        id: getEventFeedEntryId(event, index),
        event,
        eventOrdinal: getReplayEventOrdinal(event, index),
        iconEventName,
        title: getReplayEventFeedTitle(iconEventName, actorLabel, actorType),
        detail: getReplayEventFeedDetail(iconEventName, actorLabel, actorType),
      };
    });
});

const currentEventFeedEntryId = computed(() => {
  const entries = eventFeed.value;
  let currentEntryId = '';
  let low = 0;
  let high = entries.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const entry = entries[middle];
    if (entry.event.t <= currentTime.value) {
      currentEntryId = entry.id;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return currentEntryId;
});
const previousEventFeedEntry = computed(() => {
  const entries = eventFeed.value;
  let previousEntry: EventFeedEntry | undefined;

  for (const entry of entries) {
    if (entry.event.t >= currentTime.value) {
      break;
    }
    previousEntry = entry;
  }

  return previousEntry;
});
const nextEventFeedEntry = computed(() => eventFeed.value.find((entry) => entry.event.t > currentTime.value));

const activePlayers = computed(() => selectedPlayerSet.value.size);
const allVisiblePlayersSelected = computed(
  () => visiblePlayers.value.length > 0 && selectedPlayerSet.value.size === visiblePlayers.value.length,
);
const someVisiblePlayersSelected = computed(
  () => selectedPlayerSet.value.size > 0 && selectedPlayerSet.value.size < visiblePlayers.value.length,
);
const entityStates = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return {};
  }

  return getReplayEntityStateMap(match, currentTime.value, {
    deathMarkerWindowStartTime: replayWindowStartTime.value,
    keepDeathMarkersVisible: !hideDeadAfterDelay.value,
  });
});
const heatmapPoints = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  return getReplayHeatmapPoints(match, {
    selectedPlayerIds: selectedPlayerSet.value,
    filterName: selectedHeatmapEvent.value,
  });
});
const entityRows = computed<EntityRow[]>(() =>
  visiblePlayers.value
    .map((player) => {
      const state = entityStates.value[player.id];
      const liveStats = statsFor(player.id, entityStats.value);
      const finalStats = statsFor(player.id, finalEntityStats.value);
      return {
        player,
        liveStats,
        finalStats,
        status: state?.status ?? 'not-yet-seen',
        statusLabel: getReplayEntityStatusLabel(state?.status ?? 'not-yet-seen', player.type),
        deathIconEventName: state?.deathEvent?.event ? asReplayIconEventName(state.deathEvent.event) : undefined,
      };
    })
);

const entityColumnHelper = createColumnHelper<EntityRow>();
const scoreSortingFn: SortingFn<EntityRow> = (rowA, rowB, columnId) => {
  const statsA = columnId === 'finalScore' ? rowA.original.finalStats : rowA.original.liveStats;
  const statsB = columnId === 'finalScore' ? rowB.original.finalStats : rowB.original.liveStats;
  return compareEntityStats(statsA, statsB);
};
const entityScoreColumns = [
  entityColumnHelper.display({ id: 'selected', enableSorting: false }),
  entityColumnHelper.display({ id: 'icon', enableSorting: false }),
  entityColumnHelper.accessor((row) => row.player.label, { id: 'name', enableSorting: false }),
  entityColumnHelper.accessor((row) => row.liveStats, {
    id: 'liveScore',
    sortingFn: scoreSortingFn,
    sortDescFirst: true,
  }),
  entityColumnHelper.accessor((row) => row.finalStats, {
    id: 'finalScore',
    sortingFn: scoreSortingFn,
    sortDescFirst: true,
  }),
  entityColumnHelper.accessor((row) => `${row.player.type} ${row.statusLabel}`, {
    id: 'activityStatus',
    enableSorting: false,
  }),
];
const scoreboardSorting = ref<SortingState>([{ id: 'liveScore', desc: true }]);
const entityScoreTable = useVueTable({
  get data() {
    return entityRows.value;
  },
  columns: entityScoreColumns,
  getRowId: (row) => row.player.id,
  state: {
    get sorting() {
      return scoreboardSorting.value;
    },
  },
  enableMultiSort: false,
  enableSortingRemoval: false,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
});
const scoreboardRows = computed(() => entityScoreTable.getRowModel().rows);

watchEffect(() => {
  if (loading.value) {
    document.title = `Loading ${matchId.value} | Player Journey Replay`;
    return;
  }

  if (!currentMatch.value) {
    document.title = 'Match Not Found | Player Journey Replay';
    return;
  }

  document.title = `${matchId.value} | ${viewMode.value === 'heatmap' ? 'Heatmap' : 'Replay'} | Player Journey Replay`;
});

function loadMapImage(match: ReplayMatch): void {
  const image = new Image();
  image.onload = queueRender;
  image.src = mapSources[match.mapId];
  mapImage.value = image;
}

function queueRender(): void {
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(renderCanvas);
}

function renderCanvas(): void {
  const canvas = canvasRef.value;
  const match = currentMatch.value;
  if (!canvas || !match) {
    return;
  }

  drawReplay({
    canvas,
    mapImage: mapImage.value,
    match,
    currentTime: currentTime.value,
    selectedPlayerIds: selectedPlayerSet.value,
    selectedEvents: selectedEventSet.value,
    showEvents: showEvents.value,
    showTrails: showTrails.value,
    showEntityLabels: showEntityLabels.value,
    hoveredPlayerId: hoveredPlayerId.value,
    hoveredEvent: hoveredEvent.value,
    entityStats: entityStats.value,
    entityStates: entityStates.value,
    pointLimit: replayPointLimit.value,
    viewport: mapViewport.value,
    viewMode: viewMode.value,
    heatmapPoints: heatmapPoints.value,
    heatmapSize: heatmapSize.value,
    heatmapOpacity: heatmapOpacity.value,
    heatmapThreshold: heatmapThreshold.value,
    heatmapFilterName: selectedHeatmapEvent.value,
  });
}

function togglePlayback(): void {
  const match = currentMatch.value;
  if (!match || getReplayPresentationDurationMs(match) <= 0 || viewMode.value === 'heatmap') {
    return;
  }

  if (isPlaying.value) {
    stopPlayback();
  } else {
    startPlayback();
  }
}

function resetPlayback(): void {
  stopPlayback();
  currentTime.value = 0;
  hoveredReplayTarget.value = undefined;
  queueRender();
}

function setAllVisiblePlayers(value: string | number | boolean): void {
  selectedPlayers.value = value ? visiblePlayers.value.map((player) => player.id) : [];
}

function setPlayerSelected(playerId: string, value: string | number | boolean): void {
  const nextSelected = new Set(selectedPlayers.value);
  if (value) {
    nextSelected.add(playerId);
  } else {
    nextSelected.delete(playerId);
  }
  selectedPlayers.value = [...nextSelected];
}

function sortScoreboardBy(columnId: ScoreboardSortColumn): void {
  const currentSort = scoreboardSorting.value[0];
  scoreboardSorting.value = [
    {
      id: columnId,
      desc: currentSort?.id === columnId ? !currentSort.desc : true,
    },
  ];
}

function isScoreboardSortActive(columnId: ScoreboardSortColumn): boolean {
  return scoreboardSorting.value[0]?.id === columnId;
}

function getScoreboardSortDirection(columnId: ScoreboardSortColumn): ScoreSortDirection | undefined {
  const currentSort = scoreboardSorting.value[0];
  if (currentSort?.id !== columnId) {
    return undefined;
  }

  return currentSort.desc ? 'desc' : 'asc';
}

function getScoreboardSortState(columnId: ScoreboardSortColumn): ScoreSortDirection | 'none' {
  return getScoreboardSortDirection(columnId) ?? 'none';
}

function formatTime(value: number): string {
  return formatReplayClock(value);
}

function formatPreciseDuration(value: number): string {
  return formatPreciseReplayDuration(value);
}

function getEntityStats(match: ReplayMatch, maxTime = Number.POSITIVE_INFINITY): Record<string, ReplayEntityStats> {
  const stats = Object.fromEntries(match.players.map((player) => [player.id, emptyStats()])) as Record<
    string,
    ReplayEntityStats
  >;

  for (const event of match.events) {
    if (event.t > maxTime) {
      continue;
    }

    const item = stats[event.playerId];
    if (!item) {
      continue;
    }

    if (event.event === 'Kill' || event.event === 'BotKill') {
      item.kills += 1;
    } else if (DEATH_EVENTS.has(event.event)) {
      item.deaths += 1;
    } else if (event.event === 'Loot') {
      item.loot += 1;
    }
  }

  return stats;
}

function emptyStats(): ReplayEntityStats {
  return { kills: 0, deaths: 0, loot: 0 };
}

function statsFor(playerId: string, stats: Record<string, ReplayEntityStats>): ReplayEntityStats {
  return stats[playerId] ?? emptyStats();
}

function compareEntityStats(a: ReplayEntityStats, b: ReplayEntityStats): number {
  return a.kills - b.kills || a.deaths - b.deaths || a.loot - b.loot;
}

function asReplayIconEventName(eventName: ReplayEventName): ReplayIconEventName {
  return eventName as ReplayIconEventName;
}

function getHeatmapEventStyle(eventName: ReplayHeatmapFilterName): Record<string, string> {
  return {
    '--heatmap-event-color': getReplayHeatmapFilterColor(eventName),
  };
}

function clampFinite(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}

function entityStatusClass(status: ReplayEntityStatus): string {
  if (status === 'killed' || status === 'bot-killed' || status === 'storm-killed') {
    return 'is-dead';
  }

  if (status === 'telemetry-ended') {
    return 'is-ended';
  }

  return '';
}

function seekToEvent(event: ReplayEvent): void {
  const match = currentMatch.value;
  if (!match) {
    return;
  }

  stopPlayback();
  currentTime.value = Math.min(getReplayPresentationDurationMs(match), Math.max(0, event.t));
  queueRender();
}

function seekToPreviousEvent(): void {
  const entry = previousEventFeedEntry.value;
  if (entry) {
    seekToEvent(entry.event);
  }
}

function seekToNextEvent(): void {
  const entry = nextEventFeedEntry.value;
  if (entry) {
    seekToEvent(entry.event);
  }
}

function getEventFeedEntryId(event: ReplayEvent, index: number): string {
  return `${event.playerId}:${event.event}:${event.t}:${event.sequence ?? index}`;
}

function isCurrentEventFeedEntry(entry: EventFeedEntry): boolean {
  return entry.id === currentEventFeedEntryId.value;
}

function setEventFeedRowElement(entryId: string, element: unknown): void {
  const rowElement = element instanceof HTMLElement ? element : getElementFromTemplateRef(element);
  if (rowElement instanceof HTMLElement) {
    eventFeedRowElements.set(entryId, rowElement);
  } else {
    eventFeedRowElements.delete(entryId);
  }
}

function getElementFromTemplateRef(element: unknown): Element | undefined {
  if (typeof element !== 'object' || element === null || !('$el' in element)) {
    return undefined;
  }

  const templateElement = element.$el;
  return templateElement instanceof Element ? templateElement : undefined;
}

function queueEventFeedScroll(entryId: string): void {
  eventFeedScrollRequestId += 1;
  const requestId = eventFeedScrollRequestId;

  void nextTick(() => {
    if (requestId !== eventFeedScrollRequestId) {
      return;
    }

    cancelAnimationFrame(eventFeedScrollFrame);
    eventFeedScrollFrame = requestAnimationFrame(() => {
      if (requestId === eventFeedScrollRequestId) {
        scrollEventFeedEntryIntoView(entryId);
      }
    });
  });
}

function scrollEventFeedEntryIntoView(entryId: string): void {
  const rowElement = eventFeedRowElements.get(entryId);
  if (!rowElement) {
    return;
  }

  const padding = 96;
  const rowRect = rowElement.getBoundingClientRect();
  const visibleTop = padding;
  const visibleBottom = window.innerHeight - padding;

  if (rowRect.top < visibleTop) {
    window.scrollBy({ top: rowRect.top - visibleTop, behavior: 'auto' });
  } else if (rowRect.bottom > visibleBottom) {
    window.scrollBy({ top: rowRect.bottom - visibleBottom, behavior: 'auto' });
  }
}

function isReplayTargetVisible(target: ReplayInteractionTarget): boolean {
  const match = currentMatch.value;
  if (!match || viewMode.value === 'heatmap') {
    return false;
  }

  if (!selectedPlayerSet.value.has(target.playerId)) {
    return false;
  }

  if (target.type === 'entity') {
    const entityState = entityStates.value[target.playerId];
    return Boolean(
      entityState?.isVisibleOnMap &&
      entityState.markerEvent &&
      (!entityState.deathEvent || selectedEventSet.value.has(entityState.deathEvent.event)),
    );
  }

  if (POSITION_EVENTS.has(target.event.event)) {
    return false;
  }

  return visibleReplayEvents.value.includes(target.event);
}

function handleReplayPointerDown(event: PointerEvent): void {
  if (viewMode.value === 'heatmap') {
    pointerStartPoint = undefined;
    didDragPointer = false;
    setHoveredReplayTarget(undefined);
    handleCanvasPointerDown(event);
    updateCoordinateHud(event);
    return;
  }

  pointerStartPoint = getCanvasPoint(event);
  didDragPointer = false;
  handleCanvasPointerDown(event);
  updateCoordinateHud(event);
}

function handleReplayPointerMove(event: PointerEvent): void {
  if (viewMode.value === 'heatmap') {
    handleCanvasPointerMove(event);
    updateCoordinateHud(event);
    setHoveredReplayTarget(undefined);
    return;
  }

  const point = getCanvasPoint(event);
  if (pointerStartPoint && point && distance(pointerStartPoint, point) > 5) {
    didDragPointer = true;
  }

  handleCanvasPointerMove(event);
  updateCoordinateHud(event);

  if (didDragPointer) {
    setHoveredReplayTarget(undefined);
    return;
  }

  if (point) {
    updateHoverTarget(point);
  }
}

function handleReplayPointerEnd(event: PointerEvent): void {
  if (viewMode.value === 'heatmap') {
    handleCanvasPointerEnd(event);
    updateCoordinateHud(event);
    pointerStartPoint = undefined;
    didDragPointer = false;
    return;
  }

  const point = getCanvasPoint(event);
  const clickTarget =
    pointerStartPoint && point && !didDragPointer && distance(pointerStartPoint, point) <= 5
      ? getInteractionTarget(point)
      : undefined;

  handleCanvasPointerEnd(event);
  updateCoordinateHud(event);
  pointerStartPoint = undefined;
  didDragPointer = false;

  if (clickTarget?.type === 'event') {
    setHoveredReplayTarget(clickTarget);
    seekToEvent(clickTarget.event);
    return;
  }

  if (point) {
    updateHoverTarget(point);
  }
}

function handleReplayPointerCancel(event: PointerEvent): void {
  handleCanvasPointerEnd(event);
  hideCoordinateHud();
  pointerStartPoint = undefined;
  didDragPointer = false;
  setHoveredReplayTarget(undefined);
}

function clearHoverTarget(): void {
  hideCoordinateHud();
  if (!isPanning.value || viewMode.value === 'heatmap') {
    setHoveredReplayTarget(undefined);
  }
}

function updateHoverTarget(point: { x: number; y: number }): void {
  setHoveredReplayTarget(getInteractionTarget(point));
}

function setHoveredReplayTarget(target: ReplayInteractionTarget | undefined): void {
  if (sameInteractionTarget(hoveredReplayTarget.value, target)) {
    return;
  }

  hoveredReplayTarget.value = target;
  queueRender();
}

function getInteractionTarget(point: { x: number; y: number }): ReplayInteractionTarget | undefined {
  const canvas = canvasRef.value;
  const match = currentMatch.value;
  if (!canvas || !match) {
    return undefined;
  }

  return getReplayInteractionTarget({
    canvas,
    match,
    currentTime: currentTime.value,
    selectedPlayerIds: selectedPlayerSet.value,
    selectedEvents: selectedEventSet.value,
    showEvents: showEvents.value,
    entityStates: entityStates.value,
    point,
    pointLimit: replayPointLimit.value,
    viewport: mapViewport.value,
  });
}

function getCanvasPoint(event: PointerEvent): { x: number; y: number } | undefined {
  const canvas = canvasRef.value;
  if (!canvas) {
    return undefined;
  }

  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function sameInteractionTarget(
  current: ReplayInteractionTarget | undefined,
  next: ReplayInteractionTarget | undefined,
): boolean {
  if (!current || !next) {
    return current === next;
  }

  if (current.type !== next.type || current.playerId !== next.playerId) {
    return false;
  }

  if (current.type === 'event' && next.type === 'event') {
    return current.event === next.event;
  }

  return true;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

watch(
  currentMatch,
  (match) => {
    if (!match) {
      return;
    }

    currentTime.value = 0;
    stopPlayback();
    resetMapViewport();
    eventFeedRowElements.clear();
    eventFeedScrollRequestId += 1;
    selectedPlayers.value = match.players.map((player) => player.id);
    loadMapImage(match);
    queueRender();
  },
  { immediate: true },
);

watch(viewMode, (mode) => {
  stopPlayback();
  if (mode === 'heatmap') {
    setHoveredReplayTarget(undefined);
  }
  queueRender();
});

watch(
  [
    currentTime,
    selectedPlayers,
    selectedEvents,
    showEvents,
    showHumans,
    showBots,
    hideDeadAfterDelay,
    showTrails,
    showEntityLabels,
    replayPointLimit,
    viewMode,
    heatmapSize,
    heatmapOpacity,
    heatmapThreshold,
  ],
  () => {
    if (hoveredReplayTarget.value && !isReplayTargetVisible(hoveredReplayTarget.value)) {
      hoveredReplayTarget.value = undefined;
    }

    if (!isPlaying.value) {
      queueRender();
    }
  },
  { deep: true },
);

watch(
  currentEventFeedEntryId,
  (entryId) => {
    if (entryId && isPlaying.value) {
      queueEventFeedScroll(entryId);
    }
  },
  { flush: 'post' },
);

watch(
  isPlaying,
  (playing) => {
    if (playing && currentEventFeedEntryId.value) {
      queueEventFeedScroll(currentEventFeedEntryId.value);
    }
  },
  { flush: 'post' },
);

function startPlayback(): void {
  const match = currentMatch.value;
  const durationMs = match ? getReplayPresentationDurationMs(match) : 0;
  if (!match || durationMs <= 0) {
    return;
  }

  cancelAnimationFrame(animationFrame);
  if (currentTime.value >= durationMs) {
    currentTime.value = 0;
  }

  isPlaying.value = true;
  lastTick = performance.now();
  renderCanvas();
  animationFrame = requestAnimationFrame(tick);
}

function stopPlayback(): void {
  cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  lastTick = 0;
  isPlaying.value = false;
}

function tick(timestamp: number): void {
  const match = currentMatch.value;
  if (!isPlaying.value || !match) {
    return;
  }

  const durationMs = getReplayPresentationDurationMs(match);
  const elapsed = Math.max(0, timestamp - lastTick) * Number(playbackSpeed.value || 1);
  lastTick = timestamp;
  const nextTime = Math.min(durationMs, currentTime.value + elapsed);
  currentTime.value = nextTime;
  renderCanvas();

  if (nextTime >= durationMs) {
    stopPlayback();
    return;
  }

  animationFrame = requestAnimationFrame(tick);
}

onMounted(async () => {
  await loadDataset();
  await nextTick();

  if (stageRef.value) {
    resizeObserver = new ResizeObserver(handleStageResize);
    resizeObserver.observe(stageRef.value);
  }

  queueRender();
});

onBeforeUnmount(() => {
  stopPlayback();
  clearPointerState();
  cancelAnimationFrame(renderFrame);
  cancelAnimationFrame(eventFeedScrollFrame);
  eventFeedRowElements.clear();
  resizeObserver?.disconnect();
});
</script>

<template>
  <main class="match-detail-page">
    <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" class="page-alert" />
    <el-empty v-else-if="!loading && !currentMatch" description="Match ID was not found." class="page-empty">
      <template #extra>
        <el-button :icon="ArrowLeft" @click="router.push({ name: 'matches' })">Matches</el-button>
      </template>
    </el-empty>
    <el-empty v-else-if="loading" description="Loading match..." class="page-empty" />

    <div v-else-if="currentMatch" class="match-workspace">
      <section class="stage-column">
        <div ref="stageRef" class="stage-frame">
          <canvas
            ref="canvasRef"
            class="replay-canvas"
            :class="{ 'is-panning': isPanning, 'has-event-hover': isEventTargetHovered }"
            @wheel.prevent="handleCanvasWheel"
            @pointerenter="updateCoordinateHud"
            @pointerdown="handleReplayPointerDown"
            @pointermove="handleReplayPointerMove"
            @pointerup="handleReplayPointerEnd"
            @pointercancel="handleReplayPointerCancel"
            @pointerleave="clearHoverTarget"
            @lostpointercapture="handleCanvasPointerEnd"
          />
          <div
            v-if="coordinateHud.visible"
            class="map-coordinate-hud"
            :style="coordinateHudStyle"
            aria-hidden="true"
          >
            {{ coordinateHudLabel }}
          </div>
          <div
            v-if="zoomHud.visible"
            :key="zoomHud.key"
            class="map-zoom-hud"
            :class="`is-zoom-${zoomHud.direction}`"
            :style="zoomHudStyle"
            aria-hidden="true"
          >
            {{ zoomHud.label }}
          </div>
        </div>
      </section>

      <aside class="replay-panel time-panel">
        <section class="control-block timeline-control-block">
          <label class="field-label">Replay Timeline</label>
          <div class="timeline side-timeline">
            <div class="transport">
              <el-button
                circle
                size="large"
                :disabled="presentationDurationMs <= 0 || viewMode === 'heatmap'"
                :icon="isPlaying ? VideoPause : VideoPlay"
                @click="togglePlayback"
              />
              <el-button
                circle
                :disabled="!previousEventFeedEntry || viewMode === 'heatmap'"
                :icon="CaretLeft"
                title="Previous visible event"
                @click="seekToPreviousEvent"
              />
              <el-button
                circle
                :disabled="!nextEventFeedEntry || viewMode === 'heatmap'"
                :icon="CaretRight"
                title="Next visible event"
                @click="seekToNextEvent"
              />
              <el-button circle :icon="RefreshLeft" @click="resetPlayback" />
              <el-segmented v-model="playbackSpeed" :options="[0.5, 1, 2, 4, 8, 16]" class="playback-speed-control" />
            </div>
            <span class="timeline-clock">Replay {{ formatTime(currentTime) }} / {{ formatTime(presentationDurationMs) }}</span>
            <span class="timeline-context">{{ replayCoverageLabel }} observed segment | {{ replayTimeBasisLabel }}</span>
            <el-slider
              v-model="currentTime"
              :min="0"
              :max="presentationDurationMs"
              :step="100"
              :format-tooltip="formatTime"
              class="timeline-slider"
            />
          </div>
        </section>

        <section class="control-block event-feed-block">
          <div class="block-header event-feed-header">
            <label class="field-label">Event Feed</label>
            <span class="selected-count">{{ eventFeed.length }} events</span>
          </div>
          <div class="event-list">
            <el-tooltip
              v-for="entry in eventFeed"
              :key="entry.id"
              placement="left"
              :show-after="180"
              popper-class="event-help-tooltip-popper"
            >
              <template #content>
                <ReplayEventHelpTooltip :event-name="entry.iconEventName" />
              </template>

              <button
                type="button"
                class="event-row event-row-button"
                :class="{ 'is-current': isCurrentEventFeedEntry(entry) }"
                :aria-current="isCurrentEventFeedEntry(entry) ? 'true' : undefined"
                :ref="(element) => setEventFeedRowElement(entry.id, element)"
                @click="seekToEvent(entry.event)"
              >
                <span class="event-time">
                  <span>{{ formatTime(entry.event.t) }}</span>
                  <small>Event {{ entry.eventOrdinal }}/{{ currentMatch.events.length }}</small>
                </span>
                <ReplayIcon :event-name="entry.iconEventName" />
                <span class="event-copy">
                  <span class="event-title-row">
                    <span class="event-title">{{ entry.title }}</span>
                    <span class="event-code">{{ entry.event.event }}</span>
                  </span>
                  <span class="event-detail">{{ entry.detail }}</span>
                </span>
              </button>
            </el-tooltip>
            <div v-if="eventFeed.length === 0" class="empty-state">No events match the current filters.</div>
          </div>
        </section>
      </aside>

      <aside class="replay-panel meta-panel">
        <section class="control-block match-side-header">
          <el-button :icon="ArrowLeft" @click="router.push({ name: 'matches' })">Matches</el-button>
          <div>
            <label class="field-label">Match</label>
            <strong>{{ matchId }}</strong>
          </div>
        </section>

        <section class="control-block">
          <label class="field-label">View</label>
          <el-segmented v-model="viewMode" :options="viewModeOptions" class="full-width" />
        </section>

        <section v-if="viewMode === 'replay'" class="control-block">
          <label class="field-label">Point Limits</label>
          <div class="point-limit-controls">
            <div class="point-limit-row">
              <div class="block-header">
                <span>Trails and Events</span>
                <span class="selected-count">{{ replayPointLimit }}</span>
              </div>
              <el-slider v-model="replayPointLimit" :min="0" :max="maxReplayPointLimit" :step="1" />
            </div>
          </div>
        </section>

        <section v-else class="control-block">
          <div class="block-header">
            <label class="field-label">Heatmap</label>
            <span class="selected-count">{{ heatmapPoints.length }} points</span>
          </div>
          <div class="point-limit-controls">
            <div class="point-limit-row">
              <div class="block-header">
                <span class="field-label-with-help">
                  <span>Opacity</span>
                  <el-tooltip :content="heatmapControlHelpText.opacity" placement="top" :show-after="180">
                    <el-icon class="field-help-icon" aria-label="Opacity help">
                      <InfoFilled />
                    </el-icon>
                  </el-tooltip>
                </span>
                <el-input-number
                  v-model="heatmapOpacity"
                  class="heatmap-manual-input"
                  controls-position="right"
                  :min="0"
                  :max="maxHeatmapOpacity"
                  :step="1"
                  size="small"
                  aria-label="Heatmap opacity"
                />
              </div>
              <el-slider
                v-model="heatmapOpacitySliderValue"
                :min="0"
                :max="maxHeatmapOpacity"
                :step="1"
                :format-tooltip="formatHeatmapOpacityLabel"
              />
            </div>
            <div class="point-limit-row">
              <div class="block-header">
                <span class="field-label-with-help">
                  <span>Threshold</span>
                  <el-tooltip :content="heatmapControlHelpText.threshold" placement="top" :show-after="180">
                    <el-icon class="field-help-icon" aria-label="Threshold help">
                      <InfoFilled />
                    </el-icon>
                  </el-tooltip>
                </span>
                <el-input-number
                  v-model="heatmapThreshold"
                  class="heatmap-manual-input"
                  controls-position="right"
                  :step="1"
                  size="small"
                  aria-label="Heatmap threshold"
                />
              </div>
              <el-slider v-model="heatmapThresholdSliderValue" :min="0" :max="100" :step="1" />
            </div>
            <div class="point-limit-row">
              <div class="block-header">
                <span class="field-label-with-help">
                  <span>Smoothing</span>
                  <el-tooltip :content="heatmapControlHelpText.smoothing" placement="top" :show-after="180">
                    <el-icon class="field-help-icon" aria-label="Smoothing help">
                      <InfoFilled />
                    </el-icon>
                  </el-tooltip>
                </span>
                <el-input-number
                  v-model="heatmapSize"
                  class="heatmap-manual-input"
                  controls-position="right"
                  :step="1"
                  size="small"
                  aria-label="Heatmap smoothing"
                />
              </div>
              <el-slider v-model="heatmapSizeSliderValue" :min="8" :max="50" :step="1" />
            </div>
          </div>
        </section>

        <section class="control-block display-collapse-block">
          <el-collapse v-model="openDisplaySections" class="side-collapse">
            <el-collapse-item name="display-events">
              <template #title>
                <span class="collapse-title">Display and Event Types</span>
              </template>

              <div class="compact-grid display-toggle-grid">
                <el-switch v-model="showHumans" active-text="Humans" />
                <el-switch v-model="showBots" active-text="Bots" />
                <template v-if="viewMode === 'replay'">
                  <el-switch v-model="hideDeadAfterDelay" active-text="Auto-hide Death Signals" />
                  <el-switch v-model="showTrails" active-text="Trails" />
                  <el-switch v-model="showEvents" active-text="Events" />
                  <el-switch v-model="showEntityLabels" active-text="Labels" />
                </template>
              </div>

              <div class="event-types-header">
                <label class="field-label event-types-label">Event Types</label>
                <span v-if="viewMode === 'heatmap'" class="event-quick-toggle-action">
                  <span class="event-quick-toggle-tip">{{ quickToggleHeatmapLabel }}</span>
                  <el-tooltip :content="quickToggleHeatmapLabel" placement="top" :show-after="180">
                    <span class="event-quick-toggle-wrapper">
                      <el-button
                        circle
                        size="small"
                        :icon="Switch"
                        :disabled="!canQuickToggleHeatmapEvent"
                        aria-label="Toggle previous event type"
                        aria-keyshortcuts="T"
                        @click="togglePreviousHeatmapEvent"
                      />
                    </span>
                  </el-tooltip>
                </span>
              </div>
              <el-radio-group
                v-if="viewMode === 'heatmap'"
                :model-value="selectedHeatmapEvent"
                class="event-filter-list"
                @update:model-value="selectHeatmapEvent"
              >
                <el-radio v-for="eventName in heatmapEventFilters" :key="eventName" :value="eventName">
                  <span
                    class="event-filter-option is-heatmap-event-option"
                    :style="getHeatmapEventStyle(eventName)"
                  >
                    <ReplayIcon
                      :event-name="getReplayHeatmapFilterIconEvent(eventName)"
                      :player-type="getReplayHeatmapFilterPlayerType(eventName)"
                      :color="getReplayHeatmapFilterColor(eventName)"
                    />
                    <span
                      class="heatmap-heat-swatch"
                      :class="{ 'is-ratio': isReplayLootToCombatFilter(eventName) }"
                      aria-hidden="true"
                    ></span>
                    <el-tooltip placement="left" :show-after="180" popper-class="event-help-tooltip-popper">
                      <template #content>
                        <ReplayEventHelpTooltip :event-name="eventName" />
                      </template>

                      <span class="event-help-trigger">
                        <span class="event-help-label">{{ getReplayHeatmapFilterLabel(eventName) }}</span>
                        <el-icon class="event-help-icon" :aria-label="`${getReplayHeatmapFilterLabel(eventName)} info`">
                          <InfoFilled />
                        </el-icon>
                      </span>
                    </el-tooltip>
                  </span>
                </el-radio>
              </el-radio-group>
              <el-checkbox-group v-else v-model="selectedEvents" class="event-filter-list">
                <el-checkbox v-for="eventName in eventFilters" :key="eventName" :value="eventName">
                  <span class="event-filter-option">
                    <ReplayIcon :event-name="eventName" />
                    <el-tooltip placement="left" :show-after="180" popper-class="event-help-tooltip-popper">
                      <template #content>
                        <ReplayEventHelpTooltip :event-name="eventName" />
                      </template>

                      <span class="event-help-trigger">
                        <span class="event-help-label">{{ eventName }}</span>
                        <el-icon class="event-help-icon" :aria-label="`${eventName} info`">
                          <InfoFilled />
                        </el-icon>
                      </span>
                    </el-tooltip>
                  </span>
                </el-checkbox>
              </el-checkbox-group>
            </el-collapse-item>
          </el-collapse>
        </section>

        <section class="control-block players-collapse-block">
          <el-collapse v-model="openPlayerSections" class="side-collapse">
            <el-collapse-item name="players">
              <template #title>
                <span class="collapse-title">Entities Scoreboard</span>
              </template>
              <div class="scoreboard-table-shell">
                <table class="scoreboard-tanstack-table">
                  <colgroup>
                    <col class="scoreboard-col-check" />
                    <col class="scoreboard-col-icon" />
                    <col class="scoreboard-col-name" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-number" />
                    <col class="scoreboard-col-status" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th class="scoreboard-check-cell" rowspan="2" scope="col">
                        <el-checkbox
                          class="scoreboard-header-checkbox"
                          :model-value="allVisiblePlayersSelected"
                          :indeterminate="someVisiblePlayersSelected"
                          :disabled="visiblePlayers.length === 0"
                          aria-label="Select all entities"
                          @change="setAllVisiblePlayers"
                        />
                      </th>
                      <th class="scoreboard-icon-cell" rowspan="2" scope="col"></th>
                      <th class="scoreboard-name-cell" rowspan="2" scope="col">Name</th>
                      <th
                        class="scoreboard-score-heading"
                        colspan="3"
                        scope="colgroup"
                        :aria-sort="
                          getScoreboardSortDirection('liveScore') === 'asc'
                            ? 'ascending'
                            : getScoreboardSortDirection('liveScore') === 'desc'
                              ? 'descending'
                              : 'none'
                        "
                      >
                        <button
                          type="button"
                          class="scoreboard-sort-button"
                          :class="{ 'is-sort-active': isScoreboardSortActive('liveScore') }"
                          @click="sortScoreboardBy('liveScore')"
                        >
                          <span>Live</span>
                          <span
                            class="tanstack-sort-indicator"
                            :data-state="getScoreboardSortState('liveScore')"
                            aria-hidden="true"
                          >
                            <CaretTop class="sort-chevron is-top" />
                            <CaretBottom class="sort-chevron is-bottom" />
                          </span>
                        </button>
                      </th>
                      <th
                        class="scoreboard-score-heading"
                        colspan="3"
                        scope="colgroup"
                        :aria-sort="
                          getScoreboardSortDirection('finalScore') === 'asc'
                            ? 'ascending'
                            : getScoreboardSortDirection('finalScore') === 'desc'
                              ? 'descending'
                              : 'none'
                        "
                      >
                        <button
                          type="button"
                          class="scoreboard-sort-button"
                          :class="{ 'is-sort-active': isScoreboardSortActive('finalScore') }"
                          @click="sortScoreboardBy('finalScore')"
                        >
                          <span>Final</span>
                          <span
                            class="tanstack-sort-indicator"
                            :data-state="getScoreboardSortState('finalScore')"
                            aria-hidden="true"
                          >
                            <CaretTop class="sort-chevron is-top" />
                            <CaretBottom class="sort-chevron is-bottom" />
                          </span>
                        </button>
                      </th>
                      <th class="scoreboard-status-cell" rowspan="2" scope="col">Activity Status</th>
                    </tr>
                    <tr>
                      <th class="scoreboard-number-head" scope="col">K</th>
                      <th class="scoreboard-number-head" scope="col">D</th>
                      <th class="scoreboard-number-head" scope="col">L</th>
                      <th class="scoreboard-number-head" scope="col">K</th>
                      <th class="scoreboard-number-head" scope="col">D</th>
                      <th class="scoreboard-number-head" scope="col">L</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in scoreboardRows" :key="row.id">
                      <td class="scoreboard-check-cell">
                        <el-checkbox
                          :model-value="selectedPlayerSet.has(row.original.player.id)"
                          :aria-label="`Select ${row.original.player.label}`"
                          @change="setPlayerSelected(row.original.player.id, $event)"
                        />
                      </td>
                      <td class="scoreboard-icon-cell">
                        <ReplayIcon
                          v-if="row.original.deathIconEventName"
                          :event-name="row.original.deathIconEventName"
                        />
                        <ReplayIcon
                          v-else
                          :player-type="row.original.player.type"
                          :color="row.original.player.color"
                        />
                      </td>
                      <td class="scoreboard-name-cell">
                        <span class="entity-label">{{ row.original.player.label }}</span>
                      </td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('liveScore') }">{{ row.original.liveStats.kills }}</td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('liveScore') }">{{ row.original.liveStats.deaths }}</td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('liveScore') }">{{ row.original.liveStats.loot }}</td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('finalScore') }">{{ row.original.finalStats.kills }}</td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('finalScore') }">{{ row.original.finalStats.deaths }}</td>
                      <td class="score-value" :class="{ 'is-sort-active': isScoreboardSortActive('finalScore') }">{{ row.original.finalStats.loot }}</td>
                      <td class="scoreboard-status-cell">
                        <span class="entity-meta" :class="entityStatusClass(row.original.status)">
                          {{ row.original.player.type }} · {{ row.original.statusLabel }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
                <div v-if="scoreboardRows.length === 0" class="scoreboard-empty">No entities visible.</div>
              </div>
            </el-collapse-item>
          </el-collapse>
        </section>

        <section class="control-block match-info-block">
          <label class="field-label">Match Info</label>
          <div class="match-info-grid">
            <div class="info-item">
              <span>Area</span>
              <strong>{{ currentMatch.area ?? currentMatch.mapLabel }}</strong>
            </div>
            <div class="info-item">
              <span>Players</span>
              <strong>{{ playerCount }}</strong>
            </div>
            <div class="info-item">
              <span>Bots</span>
              <strong>{{ botCount }}</strong>
            </div>
            <div class="info-item">
              <span>Files Referenced</span>
              <strong>{{ fileCount }}</strong>
            </div>
            <div class="info-item">
              <span>Events</span>
              <strong>{{ currentMatch.events.length }}</strong>
            </div>
            <div class="info-item">
              <span>Replay View</span>
              <strong>{{ formatTime(presentationDurationMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Raw ts Span</span>
              <strong>{{ formatPreciseDuration(rawDurationMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Time Basis</span>
              <strong>{{ replayTimeBasisLabel }}</strong>
            </div>
            <div class="info-item">
              <span>Coverage</span>
              <strong>{{ replayCoverageLabel }}</strong>
            </div>
            <div class="info-item">
              <span>Assumed Match</span>
              <strong>{{ formatTime(assumedMatchDurationMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Extract Timer</span>
              <strong>~{{ formatTime(assumedExtractionMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Selected</span>
              <strong>{{ activePlayers }}</strong>
            </div>
          </div>

          <div class="referenced-files">
            <span>Referenced Files</span>
            <ul>
              <li v-for="file in referencedFiles" :key="file">{{ file }}</li>
            </ul>
          </div>
        </section>
      </aside>
    </div>
  </main>
</template>
