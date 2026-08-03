<script setup lang="ts">
import { computed, onMounted, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { DataAnalysis, Search, User } from '@element-plus/icons-vue';
import {
  createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useVueTable
} from '@tanstack/vue-table';
import DatasetBrowserShell from '../components/DatasetBrowserShell.vue';
import TanStackDataTable from '../components/TanStackDataTable.vue';
import { beginDevUiTrace, flushTraceToPaint, logDevClick } from '../lib/devUiTrace';
import { createReferencedFilesColumn, createViewActionColumn } from '../lib/browserTableColumns';
import { getReferencedFilesInfo } from '../lib/referencedFiles';
import { useBrowserTableController } from '../lib/useBrowserTableController';
import { useReplayDataset } from '../lib/useReplayDataset';

interface MatchTableRow {
  id: string;
  entityCount: number;
  playerCount: number;
  botCount: number;
  fileCount: number;
  referencedFilePaths: string[];
  referencedFolders: string[];
  area: string;
  searchText: string;
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();

const matchRows = computed<MatchTableRow[]>(() =>
  matches.value.map((match) => {
    const referencedFilesInfo = getReferencedFilesInfo(match);
    const playerCount = match.playerCount ?? match.players.filter((player) => player.type === 'human').length;
    const botCount = match.botCount ?? match.players.filter((player) => player.type === 'bot').length;
    const area = match.area ?? match.mapLabel;

    return {
      id: match.id,
      entityCount: playerCount + botCount,
      playerCount,
      botCount,
      fileCount: referencedFilesInfo.fileCount,
      referencedFilePaths: referencedFilesInfo.files,
      referencedFolders: referencedFilesInfo.folders,
      area,
      searchText: `${match.id} ${area} ${referencedFilesInfo.searchText}`.toLowerCase(),
    };
  }),
);

const filteredRows = computed(() => {
  const query = tableController.appliedSearchQuery.value.trim().toLowerCase();

  if (!query) {
    return matchRows.value;
  }

  return matchRows.value.filter((row) => row.searchText.includes(query));
});

watchEffect(() => {
  document.title = loading.value ? 'Loading Matches | Player Journey Replay' : `${matchRows.value.length} Matches | Player Journey Replay`;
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

const tableController = useBrowserTableController({
  tracePrefix: 'match-selection',
  getTable: () => table,
  getFilteredCount: () => filteredRows.value.length,
  getFlushData: () => ({
    totalMatches: matchRows.value.length,
  }),
});

const table = useVueTable({
  get data() {
    return filteredRows.value;
  },
  columns,
  getRowId: (row) => row.id,
  state: {
    get sorting() {
      return tableController.sorting.value;
    },
  },
  enableMultiSort: false,
  enableSortingRemoval: false,
  onSortingChange: tableController.onSortingChange,
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
});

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

onMounted(() => {
  loadDataset();
});
</script>

<template>
  <DatasetBrowserShell
    page-class="match-selection-page"
    variant="matches"
    title="Match Selection"
    :subtitle="`${matchRows.length} matches available`"
    :error="error"
  >
    <template #actions>
      <el-input
        v-model="tableController.draftSearchQuery"
        :prefix-icon="Search"
        clearable
        placeholder="Search match ID, referenced file, or area"
        class="match-search"
        @clear="tableController.handleSearchClear"
        @keyup.enter="tableController.applySearch"
      />
      <el-button :icon="User" @click="openPlayerStats($event)">Player Stats</el-button>
      <el-button :icon="DataAnalysis" @click="openHeatmap($event)">Heatmap</el-button>
    </template>

    <TanStackDataTable
        :table="table"
        empty-label="No matches found."
        row-clickable
        @row-click="openMatch"
        @sort-request="tableController.handleSort"
      />
  </DatasetBrowserShell>
</template>
