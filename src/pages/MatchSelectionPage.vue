<script setup lang="ts">
import { computed, h, onMounted, ref, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { DataAnalysis, Search, User, View } from '@element-plus/icons-vue';
import {
  createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useVueTable,
  type SortingState,
} from '@tanstack/vue-table';
import { ElButton } from 'element-plus';
import TanStackDataTable from '../components/TanStackDataTable.vue';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { ReplayMatch } from '../types/replay';

interface MatchTableRow {
  id: string;
  entityCount: number;
  playerCount: number;
  botCount: number;
  fileCount: number;
  referencedFiles: string;
  area: string;
  searchText: string;
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const draftSearchQuery = ref('');
const appliedSearchQuery = ref('');
const sorting = ref<SortingState>([]);

const matchRows = computed<MatchTableRow[]>(() =>
  matches.value.map((match) => {
    const playerCount = match.playerCount ?? match.players.filter((player) => player.type === 'human').length;
    const botCount = match.botCount ?? match.players.filter((player) => player.type === 'bot').length;
    const referencedFiles = getReferencedFiles(match).join(', ');
    const area = match.area ?? match.mapLabel;

    return {
      id: match.id,
      entityCount: playerCount + botCount,
      playerCount,
      botCount,
      fileCount: match.source?.fileCount ?? match.players.length,
      referencedFiles,
      area,
      searchText: `${match.id} ${area} ${referencedFiles}`.toLowerCase(),
    };
  }),
);

const filteredRows = computed(() => {
  const query = appliedSearchQuery.value.trim().toLowerCase();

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
  columnHelper.accessor('fileCount', {
    header: 'Files Referenced',
    cell: (info) => info.getValue(),
    meta: {
      width: '150px',
      align: 'right',
    },
  }),
  columnHelper.accessor('referencedFiles', {
    header: 'Referenced Files',
    cell: (info) => info.getValue(),
    meta: {
      minWidth: '260px',
    },
  }),
  columnHelper.accessor('area', {
    header: 'Area',
    cell: (info) => info.getValue(),
    meta: {
      width: '150px',
    },
  }),
  columnHelper.display({
    id: 'actions',
    header: '',
    enableSorting: false,
    cell: ({ row }) =>
      h(
        ElButton,
        {
          size: 'small',
          icon: View,
          onClick: (event: MouseEvent) => {
            event.stopPropagation();
            openMatch(row.original);
          },
        },
        {
          default: () => 'View',
        },
      ),
    meta: {
      width: '92px',
      align: 'right',
      sticky: 'right',
      action: true,
    },
  }),
];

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
  onSortingChange: (updater) => {
    sorting.value = typeof updater === 'function' ? updater(sorting.value) : updater;
  },
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
});

function openMatch(row: MatchTableRow): void {
  router.push({ name: 'match-detail', params: { matchId: row.id } });
}

function openHeatmap(): void {
  router.push({ name: 'event-heatmap' });
}

function openPlayerStats(): void {
  router.push({ name: 'player-stats' });
}

function getReferencedFiles(match: ReplayMatch): string[] {
  if (match.source?.files?.length) {
    return match.source.files;
  }

  if (match.source?.folders.length) {
    return match.source.folders;
  }

  return match.date ? [match.date] : [];
}

function applySearch(): void {
  appliedSearchQuery.value = draftSearchQuery.value;
}

function handleSearchClear(): void {
  draftSearchQuery.value = '';
  applySearch();
}

function handleSort(columnId: string): void {
  const column = table.getColumn(columnId);
  if (!column) {
    return;
  }

  const direction = column.getIsSorted();
  if (direction === 'asc') {
    column.toggleSorting(true, false);
    return;
  }

  if (direction === 'desc') {
    column.toggleSorting(false, false);
    return;
  }

  column.toggleSorting(column.getFirstSortDir() === 'desc', false);
}

onMounted(() => {
  loadDataset();
});
</script>

<template>
  <main class="match-selection-page">
    <section class="match-browser">
      <div class="match-browser-header">
        <div>
          <label class="field-label">Match Selection</label>
          <strong>{{ matchRows.length }} matches available</strong>
        </div>
        <div class="match-browser-actions">
          <el-input
            v-model="draftSearchQuery"
            :prefix-icon="Search"
            clearable
            placeholder="Search match ID, referenced file, or area"
            class="match-search"
            @clear="handleSearchClear"
            @keyup.enter="applySearch"
          />
          <el-button :icon="User" @click="openPlayerStats">Player Stats</el-button>
          <el-button :icon="DataAnalysis" @click="openHeatmap">Heatmap</el-button>
        </div>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />

      <TanStackDataTable
        v-else
        :table="table"
        empty-label="No matches found."
        row-clickable
        @row-click="openMatch"
        @sort-request="handleSort"
      />
    </section>
  </main>
</template>
