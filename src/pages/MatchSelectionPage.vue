<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Search, View } from '@element-plus/icons-vue';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { ReplayMatch } from '../types/replay';

interface MatchTableRow {
  match: ReplayMatch;
  id: string;
  playerCount: number;
  botCount: number;
  fileCount: number;
  folders: string;
  area: string;
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const searchQuery = ref('');

const matchRows = computed<MatchTableRow[]>(() =>
  matches.value.map((match) => ({
    match,
    id: match.id,
    playerCount: match.playerCount ?? match.players.filter((player) => player.type === 'human').length,
    botCount: match.botCount ?? match.players.filter((player) => player.type === 'bot').length,
    fileCount: match.source?.fileCount ?? match.players.length,
    folders: match.source?.folders.join(', ') || match.date,
    area: match.area ?? match.mapLabel,
  })),
);

const filteredRows = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) {
    return matchRows.value;
  }

  return matchRows.value.filter(
    (row) =>
      row.id.toLowerCase().includes(query) ||
      row.area.toLowerCase().includes(query) ||
      row.folders.toLowerCase().includes(query),
  );
});

function openMatch(row: MatchTableRow): void {
  router.push({ name: 'match-detail', params: { matchId: row.id } });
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
        <el-input
          v-model="searchQuery"
          :prefix-icon="Search"
          clearable
          placeholder="Search match ID, folder, or area"
          class="match-search"
        />
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />

      <el-table
        v-else
        v-loading="loading"
        :data="filteredRows"
        row-key="id"
        height="calc(100vh - 180px)"
        size="small"
        stripe
        @row-click="openMatch"
      >
        <el-table-column prop="id" label="Match ID" min-width="330" show-overflow-tooltip />
        <el-table-column prop="playerCount" label="Players" width="90" sortable />
        <el-table-column prop="botCount" label="Bots" width="80" sortable />
        <el-table-column prop="fileCount" label="Files Referenced" width="150" sortable />
        <el-table-column prop="folders" label="Folder Name" min-width="170" show-overflow-tooltip />
        <el-table-column prop="area" label="Area" width="150" show-overflow-tooltip />
        <el-table-column label="" width="92" fixed="right">
          <template #default="{ row }">
            <el-button size="small" :icon="View" @click.stop="openMatch(row)">View</el-button>
          </template>
        </el-table-column>
      </el-table>
    </section>
  </main>
</template>
