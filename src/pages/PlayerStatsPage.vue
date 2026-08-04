<script setup lang="ts">
import { computed, h, onMounted, ref, watch, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { DataAnalysis, Search, Tickets, User } from '@element-plus/icons-vue';
import { createColumnHelper, getCoreRowModel, getSortedRowModel, useVueTable } from '@tanstack/vue-table';
import { ElTag } from 'element-plus';
import DatasetBrowserShell from '../components/DatasetBrowserShell.vue';
import TanStackDataTable from '../components/TanStackDataTable.vue';
import { beginDevUiTrace, flushTraceToPaint, getDevEventData, logDevClick, type TraceData } from '../lib/devUiTrace';
import { createReferencedFilesColumn, createViewActionColumn } from '../lib/browserTableColumns';
import { getReferencedFilesInfo } from '../lib/referencedFiles';
import { useBrowserTableController } from '../lib/useBrowserTableController';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { MapId, PlayerType, ReplayEvent, ReplayMatch, ReplayPlayer } from '../types/replay';

type PlayerTypeFilter = PlayerType | 'all';

interface MatchOption {
  value: string;
  label: string;
  area: string;
}

interface PlayerStatsRow {
  rowId: string;
  matchId: string;
  mapId: MapId;
  area: string;
  playerId: string;
  playerLabel: string;
  playerType: PlayerType;
  totalEvents: number;
  positionSamples: number;
  kills: number;
  deaths: number;
  botKills: number;
  botDeaths: number;
  stormDeaths: number;
  lootEvents: number;
  firstSeenMs: number;
  lastSeenMs: number;
  observedMs: number;
  filesReferenced: number;
  referencedFilePaths: string[];
  referencedFolders: string[];
  searchText: string;
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedMap = ref<MapId | ''>('');
const selectedMatchId = ref('');
const selectedPlayerType = ref<PlayerTypeFilter>('all');
const pendingPlayerTypeEventData = ref<TraceData | undefined>(undefined);

const mapOptions = computed(() => {
  const options = new Map<MapId, string>();

  for (const match of matches.value) {
    options.set(match.mapId, match.area ?? match.mapLabel);
  }

  return [...options.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label));
});

const matchOptions = computed<MatchOption[]>(() =>
  matches.value
    .filter((match) => !selectedMap.value || match.mapId === selectedMap.value)
    .map((match) => {
      const area = match.area ?? match.mapLabel;

      return {
        value: match.id,
        label: `${area} | ${match.id}`,
        area,
      };
    }),
);

const playerStatsRows = computed<PlayerStatsRow[]>(() => {
  const rows: PlayerStatsRow[] = [];

  for (const match of matches.value) {
    const rowsByPlayer = new Map<string, PlayerStatsRow>();

    for (const player of match.players) {
      const row = createStatsRow(match, player);
      rowsByPlayer.set(player.id, row);
      rows.push(row);
    }

    for (const event of match.events) {
      const row = rowsByPlayer.get(event.playerId);
      if (!row) {
        continue;
      }

      applyEventToStats(row, event);
    }
  }

  for (const row of rows) {
    if (row.totalEvents === 0) {
      row.firstSeenMs = 0;
      row.lastSeenMs = 0;
      row.observedMs = 0;
      continue;
    }

    row.observedMs = Math.max(0, row.lastSeenMs - row.firstSeenMs);
  }

  return rows.sort((left, right) => {
    const areaOrder = left.area.localeCompare(right.area);
    if (areaOrder !== 0) {
      return areaOrder;
    }

    const matchOrder = left.matchId.localeCompare(right.matchId);
    if (matchOrder !== 0) {
      return matchOrder;
    }

    return left.playerLabel.localeCompare(right.playerLabel);
  });
});

const filteredRows = computed(() => {
  const query = appliedSearchQuery.value.trim().toLowerCase();

  return playerStatsRows.value.filter((row) => {
    if (selectedMap.value && row.mapId !== selectedMap.value) {
      return false;
    }

    if (selectedMatchId.value && row.matchId !== selectedMatchId.value) {
      return false;
    }

    if (selectedPlayerType.value !== 'all' && row.playerType !== selectedPlayerType.value) {
      return false;
    }

    return !query || row.searchText.includes(query);
  });
});

const summary = computed(() => {
  const matchIds = new Set<string>();
  const playerIds = new Set<string>();
  let kills = 0;
  let deaths = 0;
  let botKills = 0;
  let lootEvents = 0;

  for (const row of filteredRows.value) {
    matchIds.add(row.matchId);
    playerIds.add(row.playerId);
    kills += row.kills;
    deaths += row.deaths + row.stormDeaths;
    botKills += row.botKills;
    lootEvents += row.lootEvents;
  }

  return {
    matches: matchIds.size,
    players: playerIds.size,
    rows: filteredRows.value.length,
    kills,
    deaths,
    botKills,
    lootEvents,
  };
});

const {
  draftSearchQuery,
  appliedSearchQuery,
  sorting,
  beginTrace,
  onSortingChange,
  finalizeTrace,
  applySearch,
  handleSearchClear,
  handleSort,
} = useBrowserTableController({
  tracePrefix: 'player-stats',
  getTable: () => table,
  getFilteredCount: () => filteredRows.value.length,
  getTraceMeasurements: () => [
    {
      key: 'summary',
      label: 'evaluate summary',
      measure: () => ({
        matches: summary.value.matches,
        players: summary.value.players,
        rows: summary.value.rows,
      }),
    },
  ],
});

watchEffect(() => {
  document.title = loading.value ? 'Loading Player Stats | Player Journey Replay' : 'Player Stats | Player Journey Replay';
});

watch(
  matchOptions,
  (options) => {
    if (selectedMatchId.value && !options.some((option) => option.value === selectedMatchId.value)) {
      selectedMatchId.value = '';
    }
  },
  { immediate: true },
);

function createStatsRow(match: ReplayMatch, player: ReplayPlayer): PlayerStatsRow {
  const area = match.area ?? match.mapLabel;
  const referencedFilesInfo = getReferencedFilesInfo(match);

  return {
    rowId: `${match.id}:${player.id}`,
    matchId: match.id,
    mapId: match.mapId,
    area,
    playerId: player.id,
    playerLabel: player.label,
    playerType: player.type,
    totalEvents: 0,
    positionSamples: 0,
    kills: 0,
    deaths: 0,
    botKills: 0,
    botDeaths: 0,
    stormDeaths: 0,
    lootEvents: 0,
    firstSeenMs: Number.POSITIVE_INFINITY,
    lastSeenMs: 0,
    observedMs: 0,
    filesReferenced: referencedFilesInfo.fileCount,
    referencedFilePaths: referencedFilesInfo.files,
    referencedFolders: referencedFilesInfo.folders,
    searchText: `${player.id} ${player.label} ${match.id} ${area}`.toLowerCase(),
  };
}

function applyEventToStats(row: PlayerStatsRow, event: ReplayEvent): void {
  row.totalEvents += 1;
  row.firstSeenMs = Math.min(row.firstSeenMs, event.t);
  row.lastSeenMs = Math.max(row.lastSeenMs, event.t);

  switch (event.event) {
    case 'Position':
    case 'BotPosition':
      row.positionSamples += 1;
      break;
    case 'Kill':
      row.kills += 1;
      break;
    case 'Killed':
      row.deaths += 1;
      break;
    case 'BotKill':
      row.botKills += 1;
      break;
    case 'BotKilled':
      row.botDeaths += 1;
      break;
    case 'KilledByStorm':
      row.stormDeaths += 1;
      break;
    case 'Loot':
      row.lootEvents += 1;
      break;
  }
}

async function openMatch(row: PlayerStatsRow): Promise<void> {
  const trace = beginDevUiTrace('player-stats.open-match', {
    matchId: row.matchId,
    playerId: row.playerId,
  });

  try {
    trace?.step('before router.push');
    await router.push({ name: 'match-detail', params: { matchId: row.matchId } });
    trace?.step('after router.push');
    await flushTraceToPaint(trace);
    trace?.end();
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

function formatTime(value: number): string {
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

const columnHelper = createColumnHelper<PlayerStatsRow>();

const columns = [
  columnHelper.accessor('playerLabel', {
    header: 'Player',
    cell: (info) => info.getValue(),
    meta: {
      minWidth: '150px',
    },
  }),
  columnHelper.accessor('playerType', {
    header: 'Type',
    cell: ({ row }) =>
      h(
        ElTag,
        {
          type: row.original.playerType === 'human' ? 'success' : 'info',
          size: 'small',
        },
        {
          default: () => row.original.playerType,
        },
      ),
    meta: {
      width: '94px',
      align: 'center',
    },
  }),
  columnHelper.accessor('area', {
    header: 'Map',
    cell: (info) => info.getValue(),
    meta: {
      width: '150px',
    },
  }),
  columnHelper.accessor('matchId', {
    header: 'Match ID',
    cell: (info) => info.getValue(),
    meta: {
      minWidth: '330px',
      monospace: true,
    },
  }),
  columnHelper.accessor('kills', {
    header: 'Kills',
    cell: (info) => info.getValue(),
    meta: {
      width: '86px',
      align: 'right',
    },
  }),
  columnHelper.accessor('deaths', {
    header: 'Deaths',
    cell: (info) => info.getValue(),
    meta: {
      width: '92px',
      align: 'right',
    },
  }),
  columnHelper.accessor('botKills', {
    header: 'Bot Kills',
    cell: (info) => info.getValue(),
    meta: {
      width: '106px',
      align: 'right',
    },
  }),
  columnHelper.accessor('botDeaths', {
    header: 'Bot Deaths',
    cell: (info) => info.getValue(),
    meta: {
      width: '116px',
      align: 'right',
    },
  }),
  columnHelper.accessor('stormDeaths', {
    header: 'Storm',
    cell: (info) => info.getValue(),
    meta: {
      width: '92px',
      align: 'right',
    },
  }),
  columnHelper.accessor('lootEvents', {
    header: 'Loot',
    cell: (info) => info.getValue(),
    meta: {
      width: '86px',
      align: 'right',
    },
  }),
  columnHelper.accessor('positionSamples', {
    header: 'Positions',
    cell: (info) => info.getValue(),
    meta: {
      width: '112px',
      align: 'right',
    },
  }),
  columnHelper.accessor('totalEvents', {
    header: 'Events',
    cell: (info) => info.getValue(),
    meta: {
      width: '96px',
      align: 'right',
    },
  }),
  columnHelper.accessor('observedMs', {
    header: 'Observed',
    cell: ({ getValue }) => formatTime(getValue()),
    meta: {
      width: '112px',
      align: 'right',
      monospace: true,
    },
  }),
  createReferencedFilesColumn(columnHelper, {
    id: 'filesReferenced',
    getFileCount: (row) => row.filesReferenced,
  }),
  createViewActionColumn(columnHelper, {
    onClick: (row, event) => {
      logDevClick('player-stats.view-button', event, {
        matchId: row.matchId,
        playerId: row.playerId,
      });
      void openMatch(row);
    },
  }),
];

const table = useVueTable({
  get data() {
    return filteredRows.value;
  },
  columns,
  getRowId: (row) => row.rowId,
  state: {
    get sorting() {
      return sorting.value;
    },
  },
  enableMultiSort: false,
  enableSortingRemoval: false,
  onSortingChange,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
});

function handleMapChange(value: MapId | '' | undefined): void {
  void updateMap(value ?? '');
}

function handleMatchChange(value: string | undefined): void {
  void updateSelectedMatch(value ?? '');
}

function handlePlayerTypeChange(value: PlayerTypeFilter): void {
  void updatePlayerType(value);
}

function handlePlayerTypeClick(event: MouseEvent): void {
  pendingPlayerTypeEventData.value = getDevEventData(event);
}

async function updateMap(value: MapId | ''): Promise<void> {
  const trace = beginTrace('filter.map', {
    previousMap: selectedMap.value,
    nextMap: value,
  });

  try {
    selectedMap.value = value;
    trace?.step('updated selected map');
    await finalizeTrace(trace);
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

async function updateSelectedMatch(value: string): Promise<void> {
  const trace = beginTrace('filter.match', {
    previousMatchId: selectedMatchId.value,
    nextMatchId: value,
  });

  try {
    selectedMatchId.value = value;
    trace?.step('updated selected match');
    await finalizeTrace(trace);
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

async function updatePlayerType(value: PlayerTypeFilter): Promise<void> {
  const eventData = pendingPlayerTypeEventData.value;
  pendingPlayerTypeEventData.value = undefined;

  const trace = beginTrace('filter.player-type', {
    previousType: selectedPlayerType.value,
    nextType: value,
    ...eventData,
  });

  try {
    selectedPlayerType.value = value;
    trace?.step('updated selected player type');
    await finalizeTrace(trace);
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

async function navigateToMatches(event?: MouseEvent): Promise<void> {
  if (event) {
    logDevClick('player-stats.back-to-matches', event);
  }

  const trace = beginDevUiTrace('player-stats.back-to-matches');

  try {
    trace?.step('before router.push');
    await router.push({ name: 'matches' });
    trace?.step('after router.push');
    await flushTraceToPaint(trace);
    trace?.end();
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

function keepPlayerStatsVisible(event?: MouseEvent): void {
  if (event) {
    logDevClick('player-stats.open-player-stats', event);
  }
}

async function openHeatmap(event?: MouseEvent): Promise<void> {
  if (event) {
    logDevClick('player-stats.open-heatmap', event);
  }

  const trace = beginDevUiTrace('player-stats.open-heatmap');

  try {
    trace?.step('before router.push');
    await router.push({ name: 'event-heatmap' });
    trace?.step('after router.push');
    await flushTraceToPaint(trace);
    trace?.end();
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

onMounted(() => {
  loadDataset();
});
</script>

<template>
  <DatasetBrowserShell
    page-class="player-stats-page"
    variant="stats"
    title="Player Stats"
    :subtitle="`${summary.rows} player-match rows`"
    :error="error"
  >
    <template #actions>
      <div class="browser-nav-links" aria-label="Primary views">
        <el-button :icon="Tickets" @click="navigateToMatches($event)">Match Selection</el-button>
        <el-button :icon="User" type="primary" aria-current="page" @click="keepPlayerStatsVisible($event)">
          Player Stats
        </el-button>
        <el-button :icon="DataAnalysis" @click="openHeatmap($event)">Heatmap</el-button>
      </div>
    </template>

    <template #controls>
      <section class="browser-controls stats-controls">
        <el-select
          :model-value="selectedMap"
          clearable
          placeholder="All maps"
          class="browser-map-filter stats-filter"
          @update:model-value="handleMapChange"
        >
          <el-option label="All maps" value="" />
          <el-option v-for="option in mapOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>

        <el-radio-group
          :model-value="selectedPlayerType"
          class="browser-entity-filter"
          @click.capture="handlePlayerTypeClick"
          @update:model-value="handlePlayerTypeChange"
        >
          <el-radio-button value="human">Humans</el-radio-button>
          <el-radio-button value="bot">Bots</el-radio-button>
          <el-radio-button value="all">All</el-radio-button>
        </el-radio-group>

        <el-input
          v-model="draftSearchQuery"
          :prefix-icon="Search"
          clearable
          placeholder="Search player, match, or map"
          class="browser-search stats-search"
          @clear="handleSearchClear"
          @keyup.enter="applySearch"
        />

        <el-select
          :model-value="selectedMatchId"
          filterable
          clearable
          placeholder="All matches"
          class="browser-match-filter stats-match-filter"
          @update:model-value="handleMatchChange"
        >
          <el-option label="All matches" value="" />
          <el-option v-for="option in matchOptions" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </section>
    </template>

    <template #summary>
      <section class="stats-summary-grid">
        <div class="info-item">
          <span>Matches</span>
          <strong>{{ summary.matches }}</strong>
        </div>
        <div class="info-item">
          <span>Players</span>
          <strong>{{ summary.players }}</strong>
        </div>
        <div class="info-item">
          <span>Kills</span>
          <strong>{{ summary.kills }}</strong>
        </div>
        <div class="info-item">
          <span>Deaths</span>
          <strong>{{ summary.deaths }}</strong>
        </div>
        <div class="info-item">
          <span>Bot Kills</span>
          <strong>{{ summary.botKills }}</strong>
        </div>
        <div class="info-item">
          <span>Loot</span>
          <strong>{{ summary.lootEvents }}</strong>
        </div>
      </section>
    </template>

    <TanStackDataTable
      :table="table"
      empty-label="No player rows found."
      row-clickable
      @row-click="openMatch"
      @sort-request="handleSort"
    />
  </DatasetBrowserShell>
</template>
