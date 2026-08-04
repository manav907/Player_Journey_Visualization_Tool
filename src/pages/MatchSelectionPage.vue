<script setup lang="ts">
import { computed, onMounted, ref, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { DataAnalysis, Search, Tickets, User } from '@element-plus/icons-vue';
import {
  createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useVueTable
} from '@tanstack/vue-table';
import DatasetBrowserShell from '../components/DatasetBrowserShell.vue';
import TanStackDataTable from '../components/TanStackDataTable.vue';
import { beginDevUiTrace, flushTraceToPaint, getDevEventData, logDevClick, type TraceData } from '../lib/devUiTrace';
import { createReferencedFilesColumn, createViewActionColumn } from '../lib/browserTableColumns';
import { getReferencedFilesInfo } from '../lib/referencedFiles';
import { useBrowserTableController } from '../lib/useBrowserTableController';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { MapId, PlayerType } from '../types/replay';

type MatchPlayerTypeFilter = PlayerType | 'all';

interface MatchTableRow {
  id: string;
  mapId: MapId;
  entityCount: number;
  playerCount: number;
  botCount: number;
  kills: number;
  deaths: number;
  botKills: number;
  botDeaths: number;
  stormDeaths: number;
  lootEvents: number;
  positionSamples: number;
  totalEvents: number;
  observedMs: number;
  fileCount: number;
  referencedFilePaths: string[];
  referencedFolders: string[];
  area: string;
  searchText: string;
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedMap = ref<MapId | ''>('');
const selectedPlayerType = ref<MatchPlayerTypeFilter>('all');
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

function summarizeMatch(match: { events: Array<{ event: string; t: number }> }): {
  kills: number;
  deaths: number;
  botKills: number;
  botDeaths: number;
  stormDeaths: number;
  lootEvents: number;
  positionSamples: number;
  totalEvents: number;
  observedMs: number;
} {
  let kills = 0;
  let deaths = 0;
  let botKills = 0;
  let botDeaths = 0;
  let stormDeaths = 0;
  let lootEvents = 0;
  let positionSamples = 0;
  let firstSeenMs = Number.POSITIVE_INFINITY;
  let lastSeenMs = 0;

  for (const event of match.events) {
    firstSeenMs = Math.min(firstSeenMs, event.t);
    lastSeenMs = Math.max(lastSeenMs, event.t);

    switch (event.event) {
      case 'Position':
      case 'BotPosition':
        positionSamples += 1;
        break;
      case 'Kill':
        kills += 1;
        break;
      case 'Killed':
        deaths += 1;
        break;
      case 'BotKill':
        botKills += 1;
        break;
      case 'BotKilled':
        botDeaths += 1;
        break;
      case 'KilledByStorm':
        stormDeaths += 1;
        break;
      case 'Loot':
        lootEvents += 1;
        break;
    }
  }

  return {
    kills,
    deaths,
    botKills,
    botDeaths,
    stormDeaths,
    lootEvents,
    positionSamples,
    totalEvents: match.events.length,
    observedMs: match.events.length > 0 ? Math.max(0, lastSeenMs - firstSeenMs) : 0,
  };
}

function formatTime(value: number): string {
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

const matchRows = computed<MatchTableRow[]>(() =>
  matches.value.map((match) => {
    const referencedFilesInfo = getReferencedFilesInfo(match);
    const playerCount = match.playerCount ?? match.players.filter((player) => player.type === 'human').length;
    const botCount = match.botCount ?? match.players.filter((player) => player.type === 'bot').length;
    const area = match.area ?? match.mapLabel;
    const summary = summarizeMatch(match);

    return {
      id: match.id,
      mapId: match.mapId,
      entityCount: playerCount + botCount,
      playerCount,
      botCount,
      kills: summary.kills,
      deaths: summary.deaths,
      botKills: summary.botKills,
      botDeaths: summary.botDeaths,
      stormDeaths: summary.stormDeaths,
      lootEvents: summary.lootEvents,
      positionSamples: summary.positionSamples,
      totalEvents: summary.totalEvents,
      observedMs: summary.observedMs,
      fileCount: referencedFilesInfo.fileCount,
      referencedFilePaths: referencedFilesInfo.files,
      referencedFolders: referencedFilesInfo.folders,
      area,
      searchText: `${match.id} ${area} ${referencedFilesInfo.searchText}`.toLowerCase(),
    };
  }),
);

const filteredRows = computed(() => {
  const query = appliedSearchQuery.value.trim().toLowerCase();

  return matchRows.value.filter((row) => {
    if (selectedMap.value && row.mapId !== selectedMap.value) {
      return false;
    }

    if (selectedPlayerType.value === 'human' && row.playerCount === 0) {
      return false;
    }

    if (selectedPlayerType.value === 'bot' && row.botCount === 0) {
      return false;
    }

    return !query || row.searchText.includes(query);
  });
});

const columnHelper = createColumnHelper<MatchTableRow>();

const columns = [
  columnHelper.accessor('id', {
    header: 'Match ID',
    cell: (info) => info.getValue(),
    meta: {
      minWidth: '330px',
      monospace: true,
    },
  }),
  columnHelper.accessor('entityCount', {
    header: 'Entities',
    cell: (info) => info.getValue(),
    meta: {
      width: '100px',
      align: 'right',
    },
  }),
  columnHelper.accessor('playerCount', {
    header: 'Players',
    cell: (info) => info.getValue(),
    meta: {
      width: '90px',
      align: 'right',
    },
  }),
  columnHelper.accessor('botCount', {
    header: 'Bots',
    cell: (info) => info.getValue(),
    meta: {
      width: '80px',
      align: 'right',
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
    id: 'fileCount',
    getFileCount: (row) => row.fileCount,
  }),
  columnHelper.accessor('area', {
    header: 'Area',
    cell: (info) => info.getValue(),
    meta: {
      width: '150px',
    },
  }),
  createViewActionColumn(columnHelper, {
    onClick: (row, event) => {
      logDevClick('match-selection.view-button', event, {
        matchId: row.id,
      });
      void openMatch(row);
    },
  }),
];

const {
  draftSearchQuery,
  appliedSearchQuery,
  sorting,
  beginTrace,
  finalizeTrace,
  onSortingChange,
  applySearch,
  handleSearchClear,
  handleSort,
} = useBrowserTableController({
  tracePrefix: 'match-selection',
  getTable: () => table,
  getFilteredCount: () => filteredRows.value.length,
  getFlushData: () => ({
    totalMatches: matchRows.value.length,
  }),
});

watchEffect(() => {
  document.title = loading.value ? 'Loading Matches | Player Journey Replay' : `${filteredRows.value.length} Matches | Player Journey Replay`;
});

const table = useVueTable({
  get data() {
    return filteredRows.value;
  },
  columns,
  getRowId: (row) => row.id,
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

function handlePlayerTypeChange(value: MatchPlayerTypeFilter): void {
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

async function updatePlayerType(value: MatchPlayerTypeFilter): Promise<void> {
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

async function openMatch(row: MatchTableRow): Promise<void> {
  const trace = beginDevUiTrace('match-selection.open-match', {
    matchId: row.id,
  });

  try {
    trace?.step('before router.push');
    await router.push({ name: 'match-detail', params: { matchId: row.id } });
    trace?.step('after router.push');
    await flushTraceToPaint(trace);
    trace?.end();
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

async function openHeatmap(event?: MouseEvent): Promise<void> {
  if (event) {
    logDevClick('match-selection.open-heatmap', event);
  }

  const trace = beginDevUiTrace('match-selection.open-heatmap');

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

async function openPlayerStats(event?: MouseEvent): Promise<void> {
  if (event) {
    logDevClick('match-selection.open-player-stats', event);
  }

  const trace = beginDevUiTrace('match-selection.open-player-stats');

  try {
    trace?.step('before router.push');
    await router.push({ name: 'player-stats' });
    trace?.step('after router.push');
    await flushTraceToPaint(trace);
    trace?.end();
  } catch (error) {
    trace?.fail(error);
    throw error;
  }
}

function keepMatchSelectionVisible(event?: MouseEvent): void {
  if (event) {
    logDevClick('match-selection.open-matches', event);
  }
}

onMounted(() => {
  loadDataset();
});
</script>

<template>
  <DatasetBrowserShell
    page-class="match-selection-page"
    variant="matches"
    title="Match Selection"
    :subtitle="
      filteredRows.length === matchRows.length
        ? `${matchRows.length} matches available`
        : `${filteredRows.length} of ${matchRows.length} matches`
    "
    :error="error"
  >
    <template #actions>
      <div class="browser-nav-links" aria-label="Primary views">
        <el-button :icon="Tickets" type="primary" aria-current="page" @click="keepMatchSelectionVisible($event)">
          Match Selection
        </el-button>
        <el-button :icon="User" @click="openPlayerStats($event)">Player Stats</el-button>
        <el-button :icon="DataAnalysis" @click="openHeatmap($event)">Heatmap</el-button>
      </div>
    </template>

    <template #controls>
      <section class="browser-controls match-controls">
        <el-select
          :model-value="selectedMap"
          clearable
          placeholder="All maps"
          class="browser-map-filter match-filter"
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
          placeholder="Search match ID, referenced file, or area"
          class="browser-search match-search"
          @clear="handleSearchClear"
          @keyup.enter="applySearch"
        />
      </section>
    </template>

    <TanStackDataTable
      :table="table"
      empty-label="No matches found."
      row-clickable
      @row-click="openMatch"
      @sort-request="handleSort"
    />
  </DatasetBrowserShell>
</template>
