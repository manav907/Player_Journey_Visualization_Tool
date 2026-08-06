<script lang="ts">
interface HeatmapMapImageEntry {
  image: HTMLImageElement;
  ready: Promise<HTMLImageElement>;
}

const heatmapMapImageCache = new Map<string, HeatmapMapImageEntry>();
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect, type CSSProperties } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, InfoFilled, Switch } from '@element-plus/icons-vue';
import ReplayIcon from '../components/ReplayIcon.vue';
import ReplayEventHelpTooltip from '../components/ReplayEventHelpTooltip.vue';
import {
  REPLAY_HEATMAP_FILTERS,
  defaultHeatmapOpacity,
  drawReplayHeatmap,
  formatHeatmapOpacityLabel,
  getReplayHeatmapFilterColor,
  getReplayHeatmapFilterIconEvent,
  getReplayHeatmapFilterLabel,
  getReplayHeatmapFilterPlayerType,
  getReplayHeatmapPoints,
  heatmapControlHelpText,
  isReplayCombatZoneEvent,
  isReplayHeatmapEventName,
  isReplayHeatmapPointEventName,
  isReplayLootToCombatFilter,
  isReplaySpawnHeatmapFilter,
  maxHeatmapOpacity,
  type ReplayHeatmapFilterName,
  type ReplayHeatmapPoint,
  type ReplayHeatmapPointEventName,
} from '../lib/replayHeatmap';
import { useHeatmapEventQuickToggle } from '../lib/useHeatmapEventQuickToggle';
import { useMapCoordinateHud } from '../lib/useMapCoordinateHud';
import { getMapStage, useMapViewport } from '../lib/useMapViewport';
import { useMapZoomHud } from '../lib/useMapZoomHud';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { MapId, ReplayEvent, ReplayMatch } from '../types/replay';

interface DataDay {
  key: string;
  label: string;
  order: number;
}

interface HeatmapInspectionStats {
  samples: number;
  events: number;
  combat: number;
  deaths: number;
  kills: number;
  loot: number;
  stormDeaths: number;
  playerTravel: number;
  botTravel: number;
  travel: number;
}

interface SpawnEntityOutcome {
  matchId: string;
  playerId: string;
  playerType: 'human' | 'bot';
  spawnPoint: ReplayHeatmapPoint;
  observedMs: number;
  kills: number;
  loot: number;
  combat: number;
  travel: number;
  hasDeathSignal: boolean;
}

interface SpawnOutcomeGroupStats {
  count: number;
  matches: number;
  deathSignalEntities: number;
  totalLoot: number;
  totalCombat: number;
  avgObservedMs: number;
  avgKills: number;
  avgLoot: number;
  avgCombat: number;
  avgTravel: number;
}

interface SpawnOutcomeStats {
  entities: SpawnOutcomeGroupStats;
  players: SpawnOutcomeGroupStats;
  bots: SpawnOutcomeGroupStats;
}

interface SpawnOutcomeDisplayGroup {
  key: string;
  label: string;
  stats: SpawnOutcomeGroupStats;
}

interface InspectionCursor {
  mapX: number;
  mapY: number;
  x: number;
  y: number;
  isPinned: boolean;
}

const mapSources: Record<MapId, string> = {
  AmbroseValley: new URL('../assets/minimaps/AmbroseValley_Minimap.png', import.meta.url).href,
  GrandRift: new URL('../assets/minimaps/GrandRift_Minimap.png', import.meta.url).href,
  Lockdown: new URL('../assets/minimaps/Lockdown_Minimap.jpg', import.meta.url).href,
};

const heatmapEvents = REPLAY_HEATMAP_FILTERS;
const monthOrder: Record<string, number> = {
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12,
};

const router = useRouter();
const route = useRoute();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedMap = ref<MapId | ''>('');
const selectedMatchId = ref('');
const {
  selectedHeatmapEvent: selectedEvent,
  canQuickToggleHeatmapEvent,
  quickToggleHeatmapLabel,
  selectHeatmapEvent,
  togglePreviousHeatmapEvent,
} = useHeatmapEventQuickToggle();
const selectedDayRange = ref<[number, number]>([0, 0]);
const heatmapSize = ref(28);
const heatmapOpacity = ref(defaultHeatmapOpacity);
const heatmapThreshold = ref(5);
const minInspectionRadius = 16;
const maxInspectionRadius = 1024;
const inspectionRadius = ref(96);
const showMapCoordinates = ref(true);
const showHoverStats = ref(true);
const pinnedInspectionCursor = ref<{ mapX: number; mapY: number } | undefined>();
const dragInspectionCursor = ref<{ mapX: number; mapY: number } | undefined>();
const heatmapSummaryHelpText =
  'Full-map totals for the selected map and date range. Selected Points follows the active heatmap filter; the other totals include all supported event and travel samples.';
const coordinateHelpText = 'Shows map-space X/Y coordinates beside the cursor while hovering over the map.';
const hoverStatsHelpText =
  'Shows the inspection circle and local area stats. Hold Alt and drag on the map to place the stats cursor; release to drop it. Hold Alt and use the mouse wheel to resize it.';
const summaryItemHelpText = {
  matches: 'Matches on the selected map inside the selected date range.',
  match: 'Single selected match id. All means the heatmap uses the selected map and date range.',
  selectedPoints: 'Points drawn by the currently selected heatmap filter.',
  dates: 'The active source folder date range for the heatmap.',
  map: 'The selected minimap and telemetry map id.',
  mapEvents: 'All supported non-travel event rows in the selected map and date range.',
  combat: 'Combined combat signals: Kill, Killed, BotKill, and BotKilled. These are event signals, not full attacker-victim links.',
  loot: 'Loot interaction rows in the selected map and date range.',
  travel: 'All player and bot path samples in the selected map and date range.',
  playerTravel: 'Human player position samples in the selected map and date range.',
  botTravel: 'Bot position samples in the selected map and date range.',
} as const;
const areaStatsHudGap = 12;
const areaStatsHudBelowOffset = 34;
const areaStatsHudFallbackWidth = 190;
const areaStatsHudFallbackHeight = 230;
const areaStatsHudSpawnFallbackWidth = 244;
const areaStatsHudSpawnFallbackHeight = 332;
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
const canvasRef = ref<HTMLCanvasElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const areaStatsHudRef = ref<HTMLElement | null>(null);
const mapImage = ref<HTMLImageElement | undefined>();

let renderFrame = 0;
let resizeObserver: ResizeObserver | undefined;
let mapImageLoadId = 0;
let isPageMounted = false;
let renderRequestId = 0;
let inspectionCursorDragPointerId: number | undefined;

const { zoomHud, zoomHudStyle, showZoomHud } = useMapZoomHud({ canvasRef });

const {
  viewport: mapViewport,
  isPanning,
  resetViewport: resetMapViewport,
  handleResize: handleMapResize,
  handleWheel: handleCanvasWheel,
  handlePointerDown: handleCanvasPointerDown,
  handlePointerMove: handleCanvasPointerMove,
  handlePointerEnd: handleCanvasPointerEnd,
  clearPointerState,
} = useMapViewport({
  canvasRef,
  onChange: renderCanvas,
  onZoom: showZoomHud,
  padding: 0,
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
  padding: 0,
  minSide: 280,
});

const activeInspectionCursor = computed<InspectionCursor | undefined>(() => {
  if (!showHoverStats.value) {
    return undefined;
  }

  if (dragInspectionCursor.value) {
    const screenPoint = getMapScreenPoint(dragInspectionCursor.value.mapX, dragInspectionCursor.value.mapY);
    if (!screenPoint) {
      return undefined;
    }

    return {
      ...dragInspectionCursor.value,
      ...screenPoint,
      isPinned: true,
    };
  }

  if (pinnedInspectionCursor.value) {
    const screenPoint = getMapScreenPoint(pinnedInspectionCursor.value.mapX, pinnedInspectionCursor.value.mapY);
    if (!screenPoint) {
      return undefined;
    }

    return {
      ...pinnedInspectionCursor.value,
      ...screenPoint,
      isPinned: true,
    };
  }

  if (!coordinateHud.value.visible) {
    return undefined;
  }

  return {
    x: coordinateHud.value.x,
    y: coordinateHud.value.y,
    mapX: coordinateHud.value.mapX,
    mapY: coordinateHud.value.mapY,
    isPinned: false,
  };
});
const inspectionCursorModeLabel = computed(() =>
  dragInspectionCursor.value ? 'Placing' : pinnedInspectionCursor.value ? 'Dropped' : 'Preview',
);
const inspectionEmptyText = computed(() =>
  pinnedInspectionCursor.value
    ? 'Dropped stats cursor is outside the visible map. Pan or zoom back to it, or clear the cursor.'
    : 'Hover the map to preview stats, or hold Alt and drag to place the stats cursor.',
);

const mapOptions = computed(() => {
  const options = new Map<MapId, string>();
  for (const match of matches.value) {
    options.set(match.mapId, match.area ?? match.mapLabel);
  }

  return [...options.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
});

const matchOptions = computed(() =>
  matches.value
    .map((match) => {
      const area = match.area ?? match.mapLabel;
      return {
        value: match.id,
        label: `${area} | ${match.id}`,
      };
    })
    .sort((left, right) => left.label.localeCompare(right.label)),
);

const selectedMatch = computed(() => matches.value.find((match) => match.id === selectedMatchId.value));

const dataDays = computed<DataDay[]>(() => {
  const days = new Map<string, DataDay>();
  for (const match of matches.value) {
    for (const folder of match.source?.folders ?? []) {
      const day = parseDataDay(folder);
      if (day) {
        days.set(day.key, day);
      }
    }
  }

  return [...days.values()].sort((a, b) => a.order - b.order);
});

const selectedDateKeys = computed(() => {
  const [start, end] = normalizedDayRange();
  return new Set(dataDays.value.slice(start, end + 1).map((day) => day.key));
});

const filteredMatches = computed(() => {
  if (selectedMatch.value) {
    return [selectedMatch.value];
  }

  if (!selectedMap.value) {
    return [];
  }

  const dateKeys = selectedDateKeys.value;
  return matches.value.filter((match) => match.mapId === selectedMap.value && matchInDateRange(match, dateKeys));
});

const heatmapPoints = computed<ReplayHeatmapPoint[]>(() => {
  const points: ReplayHeatmapPoint[] = [];

  for (const match of filteredMatches.value) {
    points.push(
      ...getReplayHeatmapPoints(match, {
        filterName: selectedEvent.value,
        filter: shouldIncludeHeatmapSourceEvent,
      }),
    );
  }

  return points;
});

const inspectionPoints = computed<ReplayHeatmapPoint[]>(() => {
  const points: ReplayHeatmapPoint[] = [];

  for (const match of filteredMatches.value) {
    points.push(...getReplayHeatmapPoints(match, { filter: shouldIncludeHeatmapSourceEvent }));
  }

  return points;
});

const fullMapStats = computed(() => summarizeInspectionStats(inspectionPoints.value));
const isSpawnHeatmapSelected = computed(() => isReplaySpawnHeatmapFilter(selectedEvent.value));

const inspectionStats = computed(() => {
  const cursor = activeInspectionCursor.value;
  if (!cursor) {
    return emptyInspectionStats();
  }

  const radiusSquared = inspectionRadius.value * inspectionRadius.value;
  const centerX = cursor.mapX;
  const centerY = cursor.mapY;
  return summarizeInspectionStats(
    inspectionPoints.value.filter((point) => squaredDistance(point.px, point.py, centerX, centerY) <= radiusSquared),
  );
});

const selectedAreaPointCount = computed(() => {
  const cursor = activeInspectionCursor.value;
  if (!cursor) {
    return 0;
  }

  const radiusSquared = inspectionRadius.value * inspectionRadius.value;
  const centerX = cursor.mapX;
  const centerY = cursor.mapY;
  return heatmapPoints.value.filter((point) => squaredDistance(point.px, point.py, centerX, centerY) <= radiusSquared)
    .length;
});

const spawnOutcomes = computed<SpawnEntityOutcome[]>(() => {
  if (!isSpawnHeatmapSelected.value) {
    return [];
  }

  return filteredMatches.value.flatMap((match) => buildSpawnEntityOutcomes(match, selectedEvent.value));
});

const fullSpawnStats = computed(() => summarizeSpawnOutcomes(spawnOutcomes.value));

const areaSpawnStats = computed(() => {
  const cursor = activeInspectionCursor.value;
  if (!cursor) {
    return emptySpawnOutcomeStats();
  }

  const radiusSquared = inspectionRadius.value * inspectionRadius.value;
  const centerX = cursor.mapX;
  const centerY = cursor.mapY;
  return summarizeSpawnOutcomes(
    spawnOutcomes.value.filter(
      (outcome) => squaredDistance(outcome.spawnPoint.px, outcome.spawnPoint.py, centerX, centerY) <= radiusSquared,
    ),
  );
});

const areaSpawnStatGroups = computed(() => getSpawnOutcomeDisplayGroups(areaSpawnStats.value));
const fullSpawnStatGroups = computed(() => getSpawnOutcomeDisplayGroups(fullSpawnStats.value));

const inspectionBrushStyle = computed<CSSProperties>(() => {
  const canvas = canvasRef.value;
  const cursor = activeInspectionCursor.value;
  if (!canvas || !cursor) {
    return {};
  }

  const stage = getMapStage(canvas, { padding: 0, minSide: 280 });
  const scaledSide = stage.side * mapViewport.value.scale;
  const radius = (inspectionRadius.value / 1024) * scaledSide;

  return {
    left: `${cursor.x}px`,
    top: `${cursor.y}px`,
    width: `${radius * 2}px`,
    height: `${radius * 2}px`,
  };
});

const areaStatsHudStyle = computed<CSSProperties>(() => {
  const canvas = canvasRef.value;
  const cursor = activeInspectionCursor.value;
  if (!canvas || !cursor) {
    return {};
  }

  const rect = canvas.getBoundingClientRect();
  const hud = areaStatsHudRef.value;
  const fallbackWidth = isSpawnHeatmapSelected.value ? areaStatsHudSpawnFallbackWidth : areaStatsHudFallbackWidth;
  const fallbackHeight = isSpawnHeatmapSelected.value ? areaStatsHudSpawnFallbackHeight : areaStatsHudFallbackHeight;
  const panelWidth = hud?.offsetWidth || fallbackWidth;
  const panelHeight = hud?.offsetHeight || fallbackHeight;
  const rightCandidate = cursor.x + areaStatsHudGap;
  const leftCandidate = cursor.x - panelWidth - areaStatsHudGap;
  const belowCandidate = cursor.y + areaStatsHudBelowOffset;
  const aboveCandidate = cursor.y - panelHeight - areaStatsHudGap;
  const maxLeft = Math.max(areaStatsHudGap, rect.width - panelWidth - areaStatsHudGap);
  const maxTop = Math.max(areaStatsHudGap, rect.height - panelHeight - areaStatsHudGap);
  const left =
    rightCandidate + panelWidth <= rect.width - areaStatsHudGap
      ? rightCandidate
      : leftCandidate >= areaStatsHudGap
        ? leftCandidate
        : clamp(cursor.x - panelWidth / 2, areaStatsHudGap, maxLeft);
  const top =
    belowCandidate + panelHeight <= rect.height - areaStatsHudGap
      ? belowCandidate
      : aboveCandidate >= areaStatsHudGap
        ? aboveCandidate
        : clamp(cursor.y - panelHeight / 2, areaStatsHudGap, maxTop);

  return {
    left: `${left}px`,
    top: `${top}px`,
  };
});

const eventCounts = computed(() => {
  const counts = Object.fromEntries(heatmapEvents.map((event) => [event, 0])) as Record<ReplayHeatmapFilterName, number>;

  for (const match of filteredMatches.value) {
    for (const point of getReplayHeatmapPoints(match, { filter: shouldIncludeHeatmapSourceEvent })) {
      if (isReplayHeatmapEventName(point.event)) {
        counts[point.event] += 1;
      }
      if (isReplayCombatZoneEvent(point.event)) {
        counts.CombatZones += 1;
      }
      if (point.event === 'Loot' || isReplayCombatZoneEvent(point.event)) {
        counts.LootToCombat += 1;
      }
      if (point.event === 'Position') {
        counts.PlayerTravel += 1;
        counts.AllEntityTravel += 1;
      } else if (point.event === 'BotPosition') {
        counts.BotTravel += 1;
        counts.AllEntityTravel += 1;
      }
    }
    counts.PlayerSpawns += getReplayHeatmapPoints(match, {
      filterName: 'PlayerSpawns',
      filter: shouldIncludeHeatmapSourceEvent,
    }).length;
    counts.BotSpawns += getReplayHeatmapPoints(match, {
      filterName: 'BotSpawns',
      filter: shouldIncludeHeatmapSourceEvent,
    }).length;
    counts.AllEntitySpawns += getReplayHeatmapPoints(match, {
      filterName: 'AllEntitySpawns',
      filter: shouldIncludeHeatmapSourceEvent,
    }).length;
  }

  return counts;
});

const selectedDateLabel = computed(() => {
  const days = dataDays.value;
  if (!days.length) {
    return 'No dates';
  }

  const [start, end] = normalizedDayRange();
  return `${days[start].label} - ${days[end].label}`;
});

const selectedMapLabel = computed(() => {
  if (selectedMatch.value) {
    return selectedMatch.value.area ?? selectedMatch.value.mapLabel ?? selectedMap.value;
  }

  const option = mapOptions.value.find((entry) => entry.value === selectedMap.value);
  return option?.label ?? selectedMap.value;
});

const singleFilteredMatchId = computed(() => (filteredMatches.value.length === 1 ? filteredMatches.value[0].id : ''));

const pinSummaryMapLabel = computed(() => {
  const mapId = selectedMap.value || 'N/A';
  const label = selectedMapLabel.value;
  if (!label || label === mapId) {
    return mapId;
  }

  return `${label} (${mapId})`;
});

const inspectionCursorCoordinatesLabel = computed(() => {
  const cursor = activeInspectionCursor.value;
  if (!cursor) {
    return '-';
  }

  return `X ${formatCoordinate(cursor.mapX)} · Y ${formatCoordinate(cursor.mapY)}`;
});

const inspectionClipboardText = computed(() => {
  const cursor = activeInspectionCursor.value;
  if (!cursor) {
    return '';
  }

  const lines = [
    'Heatmap Pin Snapshot',
    `Mode: ${inspectionCursorModeLabel.value}`,
    `Map: ${pinSummaryMapLabel.value}`,
    singleFilteredMatchId.value ? `Match ID: ${singleFilteredMatchId.value}` : '',
    `Pin Coordinates: X ${formatCoordinate(cursor.mapX)}, Y ${formatCoordinate(cursor.mapY)}`,
    `Radius: ${Math.round(inspectionRadius.value)}`,
    '',
    'Area Stats',
    `Selected Points: ${selectedAreaPointCount.value}`,
    `Events: ${formatAreaStat(inspectionStats.value.events, fullMapStats.value.events)}`,
    `Combat: ${formatAreaStat(inspectionStats.value.combat, fullMapStats.value.combat)}`,
    `Death Signals: ${formatAreaStat(inspectionStats.value.deaths, fullMapStats.value.deaths)}`,
    `Loot: ${formatAreaStat(inspectionStats.value.loot, fullMapStats.value.loot)}`,
    `Travel: ${formatAreaStat(inspectionStats.value.travel, fullMapStats.value.travel)}`,
    `Loot / Events: ${formatPercent(inspectionStats.value.loot, inspectionStats.value.events)}`,
    `Combat / Events: ${formatPercent(inspectionStats.value.combat, inspectionStats.value.events)}`,
    `Death Signals / Combat: ${formatPercent(inspectionStats.value.deaths, inspectionStats.value.combat)}`,
    `Loot : Combat: ${formatAreaRatio(inspectionStats.value.loot, inspectionStats.value.combat)}`,
    `Player : Bot Path: ${formatAreaRatio(inspectionStats.value.playerTravel, inspectionStats.value.botTravel)}`,
  ].filter((line) => line.length > 0);

  if (isSpawnHeatmapSelected.value) {
    lines.push('', 'Spawn -> All Progress');
    for (const group of areaSpawnStatGroups.value) {
      lines.push(`${group.label}: ${group.stats.count} entities`);
      lines.push(
        `  Spawn -> All Loot: ${formatWholeCount(group.stats.totalLoot)} total (${formatAverageCount(group.stats.avgLoot)}/entity)`,
      );
      lines.push(
        `  Spawn -> All Combat: ${formatWholeCount(group.stats.totalCombat)} total (${formatAverageCount(group.stats.avgCombat)}/entity)`,
      );
      lines.push(
        `  Death Signal Share: ${formatPercent(group.stats.deathSignalEntities, group.stats.count)} · Avg Lifetime: ${formatDuration(group.stats.avgObservedMs)}`,
      );
    }
  }

  return lines.join('\n');
});

const copyInspectionStatus = ref<'idle' | 'copied' | 'failed'>('idle');
const copyInspectionButtonLabel = computed(() => {
  if (copyInspectionStatus.value === 'copied') {
    return 'Copied';
  }
  if (copyInspectionStatus.value === 'failed') {
    return 'Copy Failed';
  }

  return 'Copy';
});

watchEffect(() => {
  document.title = selectedMatchId.value
    ? `${selectedMatchId.value} | Event Heatmap | Player Journey Replay`
    : 'Event Heatmap | Player Journey Replay';
});

watch(
  () => route.query.matchId,
  (value) => {
    const nextMatchId = getQueryString(value);
    if (nextMatchId !== selectedMatchId.value) {
      selectedMatchId.value = nextMatchId;
    }
  },
  { immediate: true },
);

watch(
  [matches, () => selectedMatchId.value],
  ([loadedMatches, matchId]) => {
    if (!matchId || !loadedMatches.length) {
      return;
    }

    if (!loadedMatches.some((match) => match.id === matchId)) {
      selectedMatchId.value = '';
      void replaceHeatmapMatchQuery('');
    }
  },
  { immediate: true },
);

watch(
  mapOptions,
  (options) => {
    if (!options.length) {
      selectedMap.value = '';
      return;
    }

    if (!options.some((option) => option.value === selectedMap.value)) {
      selectedMap.value = options[0].value;
    }
  },
  { immediate: true },
);

watch(
  dataDays,
  (days) => {
    if (!days.length) {
      selectedDayRange.value = [0, 0];
      return;
    }

    if (selectedMatch.value) {
      selectDateRangeForMatch(selectedMatch.value);
      return;
    }

    const maxIndex = days.length - 1;
    const [start, end] = selectedDayRange.value;
    selectedDayRange.value = [Math.min(start, maxIndex), Math.min(Math.max(end, start), maxIndex)];
    if (start === 0 && end === 0) {
      selectedDayRange.value = [0, maxIndex];
    }
  },
  { immediate: true },
);

watch(
  selectedMatch,
  (match) => {
    if (!match) {
      return;
    }

    selectedMap.value = match.mapId;
    selectDateRangeForMatch(match);
  },
  { immediate: true },
);

watch(
  selectedMap,
  (mapId) => {
    clearInspectionCursor();
    loadSelectedMapImage(mapId);
  },
  { immediate: true },
);

watch([heatmapPoints, selectedEvent, heatmapSize, heatmapOpacity, heatmapThreshold], queueRender, { deep: true });

function handleMapChange(value: MapId | '' | undefined): void {
  selectedMap.value = value ?? '';

  if (selectedMatch.value && selectedMatch.value.mapId !== selectedMap.value) {
    selectedMatchId.value = '';
    void replaceHeatmapMatchQuery('');
  }
}

function handleMatchChange(value: string | undefined): void {
  selectedMatchId.value = value ?? '';
  void replaceHeatmapMatchQuery(selectedMatchId.value);
}

async function replaceHeatmapMatchQuery(matchId: string): Promise<void> {
  const nextQuery = { ...route.query };
  if (matchId) {
    nextQuery.matchId = matchId;
  } else {
    delete nextQuery.matchId;
  }

  await router.replace({ name: 'event-heatmap', query: nextQuery });
}

function selectDateRangeForMatch(match: ReplayMatch): void {
  const indexes = (match.source?.folders ?? [])
    .map((folder) => dataDays.value.findIndex((day) => day.key === folder))
    .filter((index) => index >= 0);

  if (!indexes.length) {
    return;
  }

  selectedDayRange.value = [Math.min(...indexes), Math.max(...indexes)];
}

function queueRender(): void {
  renderRequestId += 1;
  const requestId = renderRequestId;
  cancelAnimationFrame(renderFrame);

  void nextTick(() => {
    if (!isPageMounted || requestId !== renderRequestId) {
      return;
    }

    renderFrame = requestAnimationFrame(() => {
      if (isPageMounted && requestId === renderRequestId) {
        renderCanvas();
      }
    });
  });
}

function loadSelectedMapImage(mapId: MapId | ''): void {
  resetMapViewport();
  mapImageLoadId += 1;
  const loadId = mapImageLoadId;

  if (!mapId) {
    mapImage.value = undefined;
    queueRender();
    return;
  }

  const imageEntry = getMapImageEntry(mapId);
  mapImage.value = imageEntry.image;
  queueRender();

  void imageEntry.ready
    .then((image) => {
      if (loadId === mapImageLoadId && selectedMap.value === mapId) {
        mapImage.value = image;
        queueRender();
      }
    })
    .catch(() => {
      if (loadId === mapImageLoadId && selectedMap.value === mapId) {
        mapImage.value = undefined;
        queueRender();
      }
    });
}

function getMapImageEntry(mapId: MapId): HeatmapMapImageEntry {
  const cachedEntry = heatmapMapImageCache.get(mapId);
  if (cachedEntry) {
    return cachedEntry;
  }

  const image = new Image();
  image.decoding = 'async';

  const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
    image.addEventListener('load', () => resolve(image), { once: true });
    image.addEventListener('error', () => reject(new Error(`Failed to load ${mapId} minimap.`)), { once: true });
  });

  image.src = mapSources[mapId];

  const ready = (image.decode ? image.decode().then(() => image) : loaded).catch(() => loaded);
  const entry = { image, ready };
  heatmapMapImageCache.set(mapId, entry);

  void ready.catch(() => {
    if (heatmapMapImageCache.get(mapId) === entry) {
      heatmapMapImageCache.delete(mapId);
    }
  });

  return entry;
}

function renderCanvas(): void {
  const canvas = canvasRef.value;
  if (!canvas) {
    return;
  }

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
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  const stage = getMapStage(canvas, { padding: 0, minSide: 280 });
  const mapArea = {
    left: stage.left + mapViewport.value.offsetX,
    top: stage.top + mapViewport.value.offsetY,
    side: stage.side * mapViewport.value.scale,
  };

  ctx.save();
  ctx.beginPath();
  ctx.rect(stage.left, stage.top, stage.side, stage.side);
  ctx.clip();

  if (mapImage.value?.complete && mapImage.value.naturalWidth > 0) {
    ctx.drawImage(mapImage.value, mapArea.left, mapArea.top, mapArea.side, mapArea.side);
  } else {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(mapArea.left, mapArea.top, mapArea.side, mapArea.side);
  }

  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.fillRect(mapArea.left, mapArea.top, mapArea.side, mapArea.side);
  drawGrid(ctx, mapArea);
  drawReplayHeatmap(ctx, mapArea, heatmapPoints.value, {
    size: heatmapSize.value,
    opacity: heatmapOpacity.value,
    threshold: heatmapThreshold.value,
    filterName: selectedEvent.value,
  });
  ctx.restore();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1;
  ctx.strokeRect(stage.left, stage.top, stage.side, stage.side);
}

function drawGrid(ctx: CanvasRenderingContext2D, area: { left: number; top: number; side: number }): void {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i += 1) {
    const x = area.left + (area.side / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x, area.top);
    ctx.lineTo(x, area.top + area.side);
    ctx.stroke();

    const y = area.top + (area.side / 4) * i;
    ctx.beginPath();
    ctx.moveTo(area.left, y);
    ctx.lineTo(area.left + area.side, y);
    ctx.stroke();
  }
}

function normalizedDayRange(): [number, number] {
  const maxIndex = Math.max(dataDays.value.length - 1, 0);
  const start = clamp(Math.min(...selectedDayRange.value), 0, maxIndex);
  const end = clamp(Math.max(...selectedDayRange.value), 0, maxIndex);
  return [start, end];
}

function matchInDateRange(match: ReplayMatch, dateKeys: Set<string>): boolean {
  const folders = match.source?.folders ?? [];
  return folders.length === 0 || folders.some((folder) => dateKeys.has(folder));
}

function buildSpawnEntityOutcomes(match: ReplayMatch, filterName: ReplayHeatmapFilterName): SpawnEntityOutcome[] {
  if (!isReplaySpawnHeatmapFilter(filterName)) {
    return [];
  }

  const playersById = new Map(match.players.map((player) => [player.id, player]));
  const spawnPoints = getReplayHeatmapPoints(match, {
    filterName,
    filter: shouldIncludeHeatmapSourceEvent,
  });

  return spawnPoints.map((spawnPoint) => {
    const player = playersById.get(spawnPoint.playerId);
    const playerEvents = match.events
      .filter((event) => event.playerId === spawnPoint.playerId)
      .sort(compareReplayEventOrder);
    const eventsAfterSpawn = playerEvents.filter((event) => event.t >= spawnPoint.t);
    const deathEvent = eventsAfterSpawn.find((event) => isDeathSignalEvent(event.event));
    const lastEvent =
      deathEvent ?? eventsAfterSpawn[eventsAfterSpawn.length - 1] ?? playerEvents[playerEvents.length - 1];

    return {
      matchId: match.id,
      playerId: spawnPoint.playerId,
      playerType: player?.type ?? (isBotId(spawnPoint.playerId) ? 'bot' : 'human'),
      spawnPoint,
      observedMs: Math.max(0, (lastEvent?.t ?? spawnPoint.t) - spawnPoint.t),
      kills: eventsAfterSpawn.filter((event) => event.event === 'Kill' || event.event === 'BotKill').length,
      loot: eventsAfterSpawn.filter((event) => event.event === 'Loot').length,
      combat: eventsAfterSpawn.filter((event) => isReplayCombatZoneEvent(event.event)).length,
      travel: eventsAfterSpawn.filter((event) => event.event === 'Position' || event.event === 'BotPosition').length,
      hasDeathSignal: Boolean(deathEvent),
    };
  });
}

function parseDataDay(folder: string): DataDay | undefined {
  const match = /^([A-Za-z]+)_(\d{1,2})$/.exec(folder);
  if (!match) {
    return undefined;
  }

  const month = monthOrder[match[1]];
  const day = Number(match[2]);
  if (!month || !Number.isFinite(day)) {
    return undefined;
  }

  return {
    key: folder,
    label: `${match[1]} ${day}`,
    order: month * 100 + day,
  };
}

function getQueryString(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }

  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : '';
  }

  return '';
}

function shouldIncludeHeatmapSourceEvent(event: ReplayEvent): event is ReplayEvent & { event: ReplayHeatmapPointEventName } {
  if (!isReplayHeatmapPointEventName(event.event)) {
    return false;
  }

  if (event.event === 'Position' || event.event === 'BotPosition') {
    return true;
  }

  return event.event === 'BotKill' || event.event === 'BotKilled' || !isBotId(event.playerId);
}

function summarizeInspectionStats(points: ReplayHeatmapPoint[]): HeatmapInspectionStats {
  const stats = emptyInspectionStats();

  for (const point of points) {
    stats.samples += 1;

    if (point.event === 'Position') {
      stats.playerTravel += 1;
      stats.travel += 1;
      continue;
    }

    if (point.event === 'BotPosition') {
      stats.botTravel += 1;
      stats.travel += 1;
      continue;
    }

    stats.events += 1;

    if (isReplayCombatZoneEvent(point.event)) {
      stats.combat += 1;
    }

    if (point.event === 'Kill' || point.event === 'BotKill') {
      stats.kills += 1;
    }

    if (point.event === 'Killed' || point.event === 'BotKilled' || point.event === 'KilledByStorm') {
      stats.deaths += 1;
    }

    if (point.event === 'KilledByStorm') {
      stats.stormDeaths += 1;
    }

    if (point.event === 'Loot') {
      stats.loot += 1;
    }
  }

  return stats;
}

function summarizeSpawnOutcomes(outcomes: SpawnEntityOutcome[]): SpawnOutcomeStats {
  return {
    entities: summarizeSpawnOutcomeGroup(outcomes),
    players: summarizeSpawnOutcomeGroup(outcomes.filter((outcome) => outcome.playerType === 'human')),
    bots: summarizeSpawnOutcomeGroup(outcomes.filter((outcome) => outcome.playerType === 'bot')),
  };
}

function emptySpawnOutcomeStats(): SpawnOutcomeStats {
  return {
    entities: emptySpawnOutcomeGroupStats(),
    players: emptySpawnOutcomeGroupStats(),
    bots: emptySpawnOutcomeGroupStats(),
  };
}

function summarizeSpawnOutcomeGroup(outcomes: SpawnEntityOutcome[]): SpawnOutcomeGroupStats {
  if (!outcomes.length) {
    return emptySpawnOutcomeGroupStats();
  }

  const matches = new Set(outcomes.map((outcome) => outcome.matchId));

  return {
    count: outcomes.length,
    matches: matches.size,
    deathSignalEntities: outcomes.filter((outcome) => outcome.hasDeathSignal).length,
    totalLoot: outcomes.reduce((sum, outcome) => sum + outcome.loot, 0),
    totalCombat: outcomes.reduce((sum, outcome) => sum + outcome.combat, 0),
    avgObservedMs: average(outcomes.map((outcome) => outcome.observedMs)),
    avgKills: average(outcomes.map((outcome) => outcome.kills)),
    avgLoot: average(outcomes.map((outcome) => outcome.loot)),
    avgCombat: average(outcomes.map((outcome) => outcome.combat)),
    avgTravel: average(outcomes.map((outcome) => outcome.travel)),
  };
}

function emptySpawnOutcomeGroupStats(): SpawnOutcomeGroupStats {
  return {
    count: 0,
    matches: 0,
    deathSignalEntities: 0,
    totalLoot: 0,
    totalCombat: 0,
    avgObservedMs: 0,
    avgKills: 0,
    avgLoot: 0,
    avgCombat: 0,
    avgTravel: 0,
  };
}

function getSpawnOutcomeDisplayGroups(stats: SpawnOutcomeStats): SpawnOutcomeDisplayGroup[] {
  return [
    { key: 'entities', label: 'Entities', stats: stats.entities },
    { key: 'players', label: 'Players', stats: stats.players },
    { key: 'bots', label: 'Bots', stats: stats.bots },
  ];
}

function emptyInspectionStats(): HeatmapInspectionStats {
  return {
    samples: 0,
    events: 0,
    combat: 0,
    deaths: 0,
    kills: 0,
    loot: 0,
    stormDeaths: 0,
    playerTravel: 0,
    botTravel: 0,
    travel: 0,
  };
}

function squaredDistance(x: number, y: number, centerX: number, centerY: number): number {
  return (x - centerX) ** 2 + (y - centerY) ** 2;
}

function getMapScreenPoint(mapX: number, mapY: number): { x: number; y: number } | undefined {
  const canvas = canvasRef.value;
  if (!canvas) {
    return undefined;
  }

  const stage = getMapStage(canvas, { padding: 0, minSide: 280 });
  const scaledSide = stage.side * mapViewport.value.scale;
  const x = stage.left + mapViewport.value.offsetX + (mapX / 1024) * scaledSide;
  const y = stage.top + mapViewport.value.offsetY + (mapY / 1024) * scaledSide;

  if (x < stage.left || x > stage.left + stage.side || y < stage.top || y > stage.top + stage.side) {
    return undefined;
  }

  return { x, y };
}

function average(values: number[]): number {
  if (!values.length) {
    return 0;
  }

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function formatAreaStat(value: number, total: number): string {
  return `${value} · ${formatPercent(value, total)}`;
}

function formatPercent(value: number, total: number): string {
  if (total <= 0) {
    return '0%';
  }

  const percent = (value / total) * 100;
  return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

function formatAreaRatio(numerator: number, denominator: number): string {
  if (numerator <= 0 && denominator <= 0) {
    return '0:0';
  }

  if (denominator <= 0) {
    return `${numerator}:0`;
  }

  if (numerator <= 0) {
    return `0:${denominator}`;
  }

  const ratio = numerator / denominator;
  return `${ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1)}:1`;
}

function formatAverageCount(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '0.0';
}

function formatWholeCount(value: number): string {
  return Number.isFinite(value) ? `${Math.round(value)}` : '0';
}

function formatCoordinate(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '0.0';
}

function formatSpawnProgressStat(total: number, averagePerEntity: number): string {
  return `${formatWholeCount(total)} total · ${formatAverageCount(averagePerEntity)}/entity`;
}

function formatDuration(value: number): string {
  const totalSeconds = Math.round(Math.max(0, value) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (minutes <= 0) {
    return `${seconds}s`;
  }

  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function isDeathSignalEvent(eventName: ReplayEvent['event']): boolean {
  return eventName === 'Killed' || eventName === 'BotKilled' || eventName === 'KilledByStorm';
}

function isBotId(playerId: string): boolean {
  return /^\d+$/.test(playerId);
}

function compareReplayEventOrder(left: ReplayEvent, right: ReplayEvent): number {
  return left.t - right.t || (left.sequence ?? 0) - (right.sequence ?? 0);
}

function formatDateTooltip(value: number): string {
  return dataDays.value[value]?.label ?? '';
}

function getHeatmapEventStyle(eventName: ReplayHeatmapFilterName): Record<string, string> {
  return {
    '--heatmap-event-color': getReplayHeatmapFilterColor(eventName),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampFinite(value: number, min: number, max: number): number {
  return clamp(Number.isFinite(value) ? value : min, min, max);
}

let copyInspectionResetTimer: number | undefined;

async function copyInspectionSummary(): Promise<void> {
  const text = inspectionClipboardText.value;
  if (!text) {
    return;
  }

  const copied = await copyTextToClipboard(text);
  copyInspectionStatus.value = copied ? 'copied' : 'failed';

  if (copyInspectionResetTimer !== undefined) {
    window.clearTimeout(copyInspectionResetTimer);
  }

  copyInspectionResetTimer = window.setTimeout(() => {
    copyInspectionStatus.value = 'idle';
    copyInspectionResetTimer = undefined;
  }, 1800);
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) {
    return false;
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand copy when clipboard API is unavailable or blocked.
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  const textArea = document.createElement('textarea');
  textArea.value = text;
  textArea.setAttribute('readonly', 'true');
  textArea.style.position = 'fixed';
  textArea.style.top = '0';
  textArea.style.left = '0';
  textArea.style.opacity = '0';
  document.body.appendChild(textArea);
  textArea.focus();
  textArea.select();

  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textArea);
  }
}

function handleHeatmapWheel(event: WheelEvent): void {
  if (event.altKey) {
    event.preventDefault();
    const direction = event.deltaY < 0 ? 1 : -1;
    const step = Math.max(4, Math.round(inspectionRadius.value * 0.08));
    inspectionRadius.value = clamp(inspectionRadius.value + direction * step, minInspectionRadius, maxInspectionRadius);
    updateCoordinateHud(event);
    return;
  }

  handleCanvasWheel(event);
  updateCoordinateHud(event);
}

function handleHeatmapPointerDown(event: PointerEvent): void {
  if (event.button === 0 && event.altKey) {
    event.preventDefault();
    if (updateDragInspectionCursor(event)) {
      inspectionCursorDragPointerId = event.pointerId;
      canvasRef.value?.setPointerCapture(event.pointerId);
    }
    return;
  }

  handleCanvasPointerDown(event);
  updateCoordinateHud(event);
}

function handleHeatmapPointerMove(event: PointerEvent): void {
  if (event.pointerId === inspectionCursorDragPointerId) {
    event.preventDefault();
    updateDragInspectionCursor(event);
    return;
  }

  handleCanvasPointerMove(event);
  updateCoordinateHud(event);
}

function handleHeatmapPointerEnd(event: PointerEvent): void {
  if (event.pointerId === inspectionCursorDragPointerId) {
    event.preventDefault();
    updateDragInspectionCursor(event);
    if (dragInspectionCursor.value) {
      pinnedInspectionCursor.value = dragInspectionCursor.value;
    }
    dragInspectionCursor.value = undefined;
    inspectionCursorDragPointerId = undefined;
    if (canvasRef.value?.hasPointerCapture(event.pointerId)) {
      canvasRef.value.releasePointerCapture(event.pointerId);
    }
    updateCoordinateHud(event);
    return;
  }

  handleCanvasPointerEnd(event);
  updateCoordinateHud(event);
}

function handleHeatmapPointerCancel(event: PointerEvent): void {
  if (event.pointerId === inspectionCursorDragPointerId) {
    dragInspectionCursor.value = undefined;
    inspectionCursorDragPointerId = undefined;
  }

  handleCanvasPointerEnd(event);
  hideCoordinateHud();
}

function updateDragInspectionCursor(event: PointerEvent): boolean {
  updateCoordinateHud(event);
  if (!coordinateHud.value.visible) {
    return false;
  }

  dragInspectionCursor.value = {
    mapX: coordinateHud.value.mapX,
    mapY: coordinateHud.value.mapY,
  };
  return true;
}

function clearInspectionCursor(): void {
  pinnedInspectionCursor.value = undefined;
  dragInspectionCursor.value = undefined;
  inspectionCursorDragPointerId = undefined;
}

onMounted(async () => {
  isPageMounted = true;
  await loadDataset();
  await nextTick();

  if (stageRef.value) {
    resizeObserver = new ResizeObserver(handleMapResize);
    resizeObserver.observe(stageRef.value);
  }

  queueRender();
});

onBeforeUnmount(() => {
  isPageMounted = false;
  clearPointerState();
  if (copyInspectionResetTimer !== undefined) {
    window.clearTimeout(copyInspectionResetTimer);
    copyInspectionResetTimer = undefined;
  }
  cancelAnimationFrame(renderFrame);
  resizeObserver?.disconnect();
});
</script>

<template>
  <main class="heatmap-page">
    <section class="heatmap-stage-column">
      <div ref="stageRef" class="heatmap-stage-frame">
        <canvas
          ref="canvasRef"
          class="heatmap-canvas"
          :class="{ 'is-panning': isPanning }"
          @wheel="handleHeatmapWheel"
          @pointerenter="updateCoordinateHud"
          @pointerdown="handleHeatmapPointerDown"
          @pointermove="handleHeatmapPointerMove"
          @pointerup="handleHeatmapPointerEnd"
          @pointercancel="handleHeatmapPointerCancel"
          @pointerleave="hideCoordinateHud"
          @lostpointercapture="handleHeatmapPointerEnd"
        />
        <div
          v-if="activeInspectionCursor"
          class="map-inspection-circle"
          :class="{ 'is-pinned': activeInspectionCursor.isPinned }"
          :style="inspectionBrushStyle"
          aria-hidden="true"
        ></div>
        <div
          v-if="coordinateHud.visible && showMapCoordinates"
          class="map-coordinate-hud"
          :style="coordinateHudStyle"
          aria-hidden="true"
        >
          {{ coordinateHudLabel }}
        </div>
        <div
          v-if="activeInspectionCursor"
          ref="areaStatsHudRef"
          class="map-area-stats-hud"
          :class="{ 'is-pinned': activeInspectionCursor.isPinned, 'is-spawn': isSpawnHeatmapSelected }"
          :style="areaStatsHudStyle"
          aria-hidden="true"
        >
          <div class="area-stats-title">{{ inspectionCursorModeLabel }} Area · R {{ Math.round(inspectionRadius) }}</div>
          <div class="area-stats-tip">Alt + drag to place · Alt + wheel to resize</div>
          <div class="area-stats-grid">
            <span>Events</span>
            <strong>{{ formatAreaStat(inspectionStats.events, fullMapStats.events) }}</strong>
            <span>Combat</span>
            <strong>{{ formatAreaStat(inspectionStats.combat, fullMapStats.combat) }}</strong>
            <span>Death Signals</span>
            <strong>{{ formatAreaStat(inspectionStats.deaths, fullMapStats.deaths) }}</strong>
            <span>Loot</span>
            <strong>{{ formatAreaStat(inspectionStats.loot, fullMapStats.loot) }}</strong>
            <span>Travel</span>
            <strong>{{ formatAreaStat(inspectionStats.travel, fullMapStats.travel) }}</strong>
          </div>
          <div class="area-stats-divider"></div>
          <div class="area-stats-grid">
            <span>Loot / Events</span>
            <strong>{{ formatPercent(inspectionStats.loot, inspectionStats.events) }}</strong>
            <span>Combat / Events</span>
            <strong>{{ formatPercent(inspectionStats.combat, inspectionStats.events) }}</strong>
            <span>Death Signals / Combat</span>
            <strong>{{ formatPercent(inspectionStats.deaths, inspectionStats.combat) }}</strong>
            <span>Loot : Combat</span>
            <strong>{{ formatAreaRatio(inspectionStats.loot, inspectionStats.combat) }}</strong>
            <span>Player : Bot Path</span>
            <strong>{{ formatAreaRatio(inspectionStats.playerTravel, inspectionStats.botTravel) }}</strong>
          </div>
          <template v-if="isSpawnHeatmapSelected">
            <div class="area-stats-divider"></div>
            <div class="area-stats-title area-stats-title-secondary">Spawn -&gt; All Progress</div>
            <div class="area-stats-grid">
              <template v-for="group in areaSpawnStatGroups" :key="`spawn-progress-${group.key}`">
                <span>{{ group.label }} Loot</span>
                <strong>{{ formatSpawnProgressStat(group.stats.totalLoot, group.stats.avgLoot) }}</strong>
                <span>{{ group.label }} Combat</span>
                <strong>{{ formatSpawnProgressStat(group.stats.totalCombat, group.stats.avgCombat) }}</strong>
              </template>
            </div>
          </template>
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

    <aside class="heatmap-panel heatmap-inspector-panel">
      <section class="control-block match-side-header">
        <div>
          <label class="field-label">Area Inspector</label>
          <strong>{{ getReplayHeatmapFilterLabel(selectedEvent) }}</strong>
        </div>
      </section>

      <section class="control-block">
        <div class="block-header">
          <label class="field-label">{{ isSpawnHeatmapSelected ? 'First-Seen Outcomes' : 'Area Stats' }}</label>
          <span class="selected-count">{{ inspectionCursorModeLabel }} · R {{ Math.round(inspectionRadius) }}</span>
          <el-button v-if="pinnedInspectionCursor" size="small" @click="clearInspectionCursor">Clear</el-button>
        </div>
        <div v-if="!showHoverStats" class="empty-state">Stats cursor is switched off.</div>
        <div v-else-if="!activeInspectionCursor" class="empty-state">{{ inspectionEmptyText }}</div>
        <template v-else-if="isSpawnHeatmapSelected">
          <div class="inspector-pin-summary">
            <div class="block-header inspector-export-header">
              <label class="field-label">Pin Snapshot</label>
              <el-button
                size="small"
                class="inspector-copy-button"
                :class="`is-${copyInspectionStatus}`"
                :disabled="!inspectionClipboardText"
                @click="copyInspectionSummary"
              >
                {{ copyInspectionButtonLabel }}
              </el-button>
            </div>
            <div class="inspector-stat-grid inspector-stat-grid-compact inspector-pin-meta-grid">
              <div class="info-item">
                <span>Pin Mode</span>
                <strong>{{ inspectionCursorModeLabel }}</strong>
              </div>
              <div class="info-item">
                <span>Pin Coordinates</span>
                <strong>{{ inspectionCursorCoordinatesLabel }}</strong>
              </div>
              <div class="info-item">
                <span>Radius</span>
                <strong>R {{ Math.round(inspectionRadius) }}</strong>
              </div>
              <div class="info-item">
                <span>Map</span>
                <strong>{{ pinSummaryMapLabel }}</strong>
              </div>
              <div v-if="singleFilteredMatchId" class="info-item wide">
                <span>Match ID</span>
                <strong>{{ singleFilteredMatchId }}</strong>
              </div>
            </div>
          </div>
          <p class="inspector-note">
            Observed lifetime uses each entity's first recorded position to first death signal, or last recorded telemetry
            when no death signal exists.
          </p>
          <div class="inspector-stat-grid inspector-stat-grid-compact">
            <div class="info-item">
              <span>Selected First-Seen Points</span>
              <strong>{{ selectedAreaPointCount }}</strong>
            </div>
            <div class="info-item">
              <span>All Entities</span>
              <strong>{{ areaSpawnStats.entities.count }}</strong>
            </div>
            <div class="info-item">
              <span>Events</span>
              <strong>{{ formatAreaStat(inspectionStats.events, fullMapStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Combat</span>
              <strong>{{ formatAreaStat(inspectionStats.combat, fullMapStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Death Signals</span>
              <strong>{{ formatAreaStat(inspectionStats.deaths, fullMapStats.deaths) }}</strong>
            </div>
            <div class="info-item">
              <span>Loot</span>
              <strong>{{ formatAreaStat(inspectionStats.loot, fullMapStats.loot) }}</strong>
            </div>
            <div class="info-item">
              <span>Travel</span>
              <strong>{{ formatAreaStat(inspectionStats.travel, fullMapStats.travel) }}</strong>
            </div>
          </div>
          <div class="inspector-stat-grid inspector-stat-grid-compact">
            <div class="info-item">
              <span>Loot / Events</span>
              <strong>{{ formatPercent(inspectionStats.loot, inspectionStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Combat / Events</span>
              <strong>{{ formatPercent(inspectionStats.combat, inspectionStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Death Signals / Combat</span>
              <strong>{{ formatPercent(inspectionStats.deaths, inspectionStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Loot : Combat</span>
              <strong>{{ formatAreaRatio(inspectionStats.loot, inspectionStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Player : Bot Path</span>
              <strong>{{ formatAreaRatio(inspectionStats.playerTravel, inspectionStats.botTravel) }}</strong>
            </div>
          </div>
          <div class="spawn-split-list">
            <section v-for="group in areaSpawnStatGroups" :key="group.key" class="spawn-stat-group">
              <div class="spawn-stat-group-header">
                <span>{{ group.label }}</span>
                <strong>{{ group.stats.count }}</strong>
              </div>
              <div class="inspector-stat-grid">
                <div class="info-item">
                  <span>Matches</span>
                  <strong>{{ group.stats.matches }}</strong>
                </div>
                <div class="info-item">
                  <span>Avg Observed Lifetime</span>
                  <strong>{{ formatDuration(group.stats.avgObservedMs) }}</strong>
                </div>
                <div class="info-item">
                  <span>Death Signal Share</span>
                  <strong>{{ formatPercent(group.stats.deathSignalEntities, group.stats.count) }}</strong>
                </div>
                <div class="info-item">
                  <span>Avg Kills</span>
                  <strong>{{ formatAverageCount(group.stats.avgKills) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Loot (Total)</span>
                  <strong>{{ formatWholeCount(group.stats.totalLoot) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Loot / Entity</span>
                  <strong>{{ formatAverageCount(group.stats.avgLoot) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Combat (Total)</span>
                  <strong>{{ formatWholeCount(group.stats.totalCombat) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Combat / Entity</span>
                  <strong>{{ formatAverageCount(group.stats.avgCombat) }}</strong>
                </div>
              </div>
            </section>
          </div>
        </template>
        <template v-else>
          <div class="inspector-pin-summary">
            <div class="block-header inspector-export-header">
              <label class="field-label">Pin Snapshot</label>
              <el-button
                size="small"
                class="inspector-copy-button"
                :class="`is-${copyInspectionStatus}`"
                :disabled="!inspectionClipboardText"
                @click="copyInspectionSummary"
              >
                {{ copyInspectionButtonLabel }}
              </el-button>
            </div>
            <div class="inspector-stat-grid inspector-stat-grid-compact inspector-pin-meta-grid">
              <div class="info-item">
                <span>Pin Mode</span>
                <strong>{{ inspectionCursorModeLabel }}</strong>
              </div>
              <div class="info-item">
                <span>Pin Coordinates</span>
                <strong>{{ inspectionCursorCoordinatesLabel }}</strong>
              </div>
              <div class="info-item">
                <span>Radius</span>
                <strong>R {{ Math.round(inspectionRadius) }}</strong>
              </div>
              <div class="info-item">
                <span>Map</span>
                <strong>{{ pinSummaryMapLabel }}</strong>
              </div>
              <div v-if="singleFilteredMatchId" class="info-item wide">
                <span>Match ID</span>
                <strong>{{ singleFilteredMatchId }}</strong>
              </div>
            </div>
          </div>
          <div class="inspector-stat-grid inspector-stat-grid-compact">
            <div class="info-item">
              <span>Selected Points</span>
              <strong>{{ selectedAreaPointCount }}</strong>
            </div>
            <div class="info-item">
              <span>Events</span>
              <strong>{{ formatAreaStat(inspectionStats.events, fullMapStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Combat</span>
              <strong>{{ formatAreaStat(inspectionStats.combat, fullMapStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Death Signals</span>
              <strong>{{ formatAreaStat(inspectionStats.deaths, fullMapStats.deaths) }}</strong>
            </div>
            <div class="info-item">
              <span>Loot</span>
              <strong>{{ formatAreaStat(inspectionStats.loot, fullMapStats.loot) }}</strong>
            </div>
            <div class="info-item">
              <span>Travel</span>
              <strong>{{ formatAreaStat(inspectionStats.travel, fullMapStats.travel) }}</strong>
            </div>
          </div>
          <div class="inspector-stat-grid">
            <div class="info-item">
              <span>Loot / Events</span>
              <strong>{{ formatPercent(inspectionStats.loot, inspectionStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Combat / Events</span>
              <strong>{{ formatPercent(inspectionStats.combat, inspectionStats.events) }}</strong>
            </div>
            <div class="info-item">
              <span>Death Signals / Combat</span>
              <strong>{{ formatPercent(inspectionStats.deaths, inspectionStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Loot : Combat</span>
              <strong>{{ formatAreaRatio(inspectionStats.loot, inspectionStats.combat) }}</strong>
            </div>
            <div class="info-item">
              <span>Player : Bot Path</span>
              <strong>{{ formatAreaRatio(inspectionStats.playerTravel, inspectionStats.botTravel) }}</strong>
            </div>
          </div>
        </template>
      </section>

      <section v-if="isSpawnHeatmapSelected" class="control-block">
        <div class="block-header">
          <label class="field-label">Full-Map First-Seen Baseline</label>
          <span class="selected-count">{{ fullSpawnStats.entities.count }} entities</span>
        </div>
        <div class="spawn-split-list">
          <section v-for="group in fullSpawnStatGroups" :key="group.key" class="spawn-stat-group">
            <div class="spawn-stat-group-header">
              <span>{{ group.label }}</span>
              <strong>{{ group.stats.count }}</strong>
            </div>
            <div class="inspector-stat-grid">
              <div class="info-item">
                <span>Matches</span>
                <strong>{{ group.stats.matches }}</strong>
              </div>
              <div class="info-item">
                <span>Avg Observed Lifetime</span>
                <strong>{{ formatDuration(group.stats.avgObservedMs) }}</strong>
              </div>
              <div class="info-item">
                <span>Death Signal Share</span>
                <strong>{{ formatPercent(group.stats.deathSignalEntities, group.stats.count) }}</strong>
              </div>
              <div class="info-item">
                <span>Avg Kills</span>
                <strong>{{ formatAverageCount(group.stats.avgKills) }}</strong>
              </div>
              <div class="info-item">
                  <span>Spawn -&gt; All Loot (Total)</span>
                  <strong>{{ formatWholeCount(group.stats.totalLoot) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Loot / Entity</span>
                <strong>{{ formatAverageCount(group.stats.avgLoot) }}</strong>
              </div>
              <div class="info-item">
                  <span>Spawn -&gt; All Combat (Total)</span>
                  <strong>{{ formatWholeCount(group.stats.totalCombat) }}</strong>
                </div>
                <div class="info-item">
                  <span>Spawn -&gt; All Combat / Entity</span>
                <strong>{{ formatAverageCount(group.stats.avgCombat) }}</strong>
              </div>
            </div>
          </section>
        </div>
      </section>
    </aside>

    <aside class="heatmap-panel">
      <section class="control-block match-side-header">
        <el-button :icon="ArrowLeft" @click="router.push({ name: 'matches' })">Matches</el-button>
        <div>
          <label class="field-label">Event Heatmap</label>
          <strong>{{ selectedMap || 'Loading' }}</strong>
        </div>
      </section>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />
      <el-empty v-else-if="loading" description="Loading heatmap..." />

      <template v-else>
        <section class="control-block">
          <label class="field-label">Map</label>
          <el-select :model-value="selectedMap" class="full-width" @update:model-value="handleMapChange">
            <el-option v-for="option in mapOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>
        </section>

        <section class="control-block">
          <label class="field-label">Match</label>
          <el-select
            :model-value="selectedMatchId"
            filterable
            clearable
            placeholder="All matches"
            class="full-width"
            @update:model-value="handleMatchChange"
          >
            <el-option label="All matches" value="" />
            <el-option v-for="option in matchOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label field-label-with-help">
              <span>Date Range</span>
              <el-tooltip :content="heatmapControlHelpText.dateRange" placement="top" :show-after="180">
                <el-icon class="field-help-icon" aria-label="Date range help">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </label>
            <span class="selected-count">{{ selectedDateLabel }}</span>
          </div>
          <el-slider
            v-model="selectedDayRange"
            range
            :min="0"
            :max="Math.max(dataDays.length - 1, 0)"
            :disabled="dataDays.length <= 1"
            :format-tooltip="formatDateTooltip"
          />
        </section>

        <section class="control-block">
          <div class="event-types-header">
            <label class="field-label">Event Types</label>
            <span class="event-quick-toggle-action">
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
            :model-value="selectedEvent"
            class="event-filter-list"
            @update:model-value="selectHeatmapEvent"
          >
            <el-radio v-for="eventName in heatmapEvents" :key="eventName" :value="eventName">
              <span class="heatmap-event-option" :style="getHeatmapEventStyle(eventName)">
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
                <span class="player-type">{{ eventCounts[eventName] }}</span>
              </span>
            </el-radio>
          </el-radio-group>
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label field-label-with-help">
              <span>Opacity</span>
              <el-tooltip :content="heatmapControlHelpText.opacity" placement="top" :show-after="180">
                <el-icon class="field-help-icon" aria-label="Opacity help">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </label>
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
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label field-label-with-help">
              <span>Threshold</span>
              <el-tooltip :content="heatmapControlHelpText.threshold" placement="top" :show-after="180">
                <el-icon class="field-help-icon" aria-label="Threshold help">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </label>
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
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label field-label-with-help">
              <span>Smoothing</span>
              <el-tooltip :content="heatmapControlHelpText.smoothing" placement="top" :show-after="180">
                <el-icon class="field-help-icon" aria-label="Smoothing help">
                  <InfoFilled />
                </el-icon>
              </el-tooltip>
            </label>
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
        </section>

        <section class="control-block match-info-block">
          <label class="field-label field-label-with-help">
            <span>Summary</span>
            <el-tooltip :content="heatmapSummaryHelpText" placement="top" :show-after="180">
              <el-icon class="field-help-icon" aria-label="Summary help">
                <InfoFilled />
              </el-icon>
            </el-tooltip>
          </label>
          <div class="match-info-grid">
            <div class="info-item">
              <span class="info-item-label">
                <span>Matches</span>
                <el-tooltip :content="summaryItemHelpText.matches" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Matches summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ filteredMatches.length }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Selected Points</span>
                <el-tooltip :content="summaryItemHelpText.selectedPoints" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Selected points summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ heatmapPoints.length }}</strong>
            </div>
            <div class="info-item wide">
              <span class="info-item-label">
                <span>Match</span>
                <el-tooltip :content="summaryItemHelpText.match" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Match summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ selectedMatchId || 'All' }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Dates</span>
                <el-tooltip :content="summaryItemHelpText.dates" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Dates summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ selectedDateLabel }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Map</span>
                <el-tooltip :content="summaryItemHelpText.map" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Map summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ selectedMap }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Map Events</span>
                <el-tooltip :content="summaryItemHelpText.mapEvents" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Map events summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.events }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Combat</span>
                <el-tooltip :content="summaryItemHelpText.combat" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Combat summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.combat }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Loot</span>
                <el-tooltip :content="summaryItemHelpText.loot" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Loot summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.loot }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Travel</span>
                <el-tooltip :content="summaryItemHelpText.travel" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Travel summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.travel }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Player Travel</span>
                <el-tooltip :content="summaryItemHelpText.playerTravel" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Player travel summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.playerTravel }}</strong>
            </div>
            <div class="info-item">
              <span class="info-item-label">
                <span>Bot Travel</span>
                <el-tooltip :content="summaryItemHelpText.botTravel" placement="top" :show-after="180">
                  <el-icon class="field-help-icon info-item-help-icon" aria-label="Bot travel summary help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <strong>{{ fullMapStats.botTravel }}</strong>
            </div>
          </div>
        </section>

        <section class="control-block cursor-tools-block">
          <label class="field-label">Cursor Tools</label>
          <div class="cursor-tool-toggle-list">
            <div class="cursor-tool-toggle">
              <span class="field-label-with-help cursor-tool-label">
                <span>Coordinates</span>
                <el-tooltip :content="coordinateHelpText" placement="top" :show-after="180">
                  <el-icon class="field-help-icon" aria-label="Coordinates help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <el-switch v-model="showMapCoordinates" aria-label="Show map coordinates" />
            </div>
            <div class="cursor-tool-toggle">
              <span class="field-label-with-help cursor-tool-label">
                <span>Stats Cursor</span>
                <el-tooltip :content="hoverStatsHelpText" placement="top" :show-after="180">
                  <el-icon class="field-help-icon" aria-label="Stats cursor help">
                    <InfoFilled />
                  </el-icon>
                </el-tooltip>
              </span>
              <el-switch v-model="showHoverStats" aria-label="Show stats cursor" />
            </div>
          </div>
        </section>
      </template>
    </aside>
  </main>
</template>
