<script setup lang="ts">
import { computed, onMounted, ref, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { DataAnalysis, Search, User, View } from '@element-plus/icons-vue';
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
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const searchQuery = ref('');

const matchRows = computed<MatchTableRow[]>(() =>
  matches.value.map((match) => {
    const playerCount = match.playerCount ?? match.players.filter((player) => player.type === 'human').length;
    const botCount = match.botCount ?? match.players.filter((player) => player.type === 'bot').length;

    return {
      id: match.id,
      entityCount: playerCount + botCount,
      playerCount,
      botCount,
      fileCount: match.source?.fileCount ?? match.players.length,
      referencedFiles: getReferencedFiles(match).join(', '),
      area: match.area ?? match.mapLabel,
    };
  }),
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
      row.referencedFiles.toLowerCase().includes(query),
  );
});

watchEffect(() => {
  document.title = loading.value ? 'Loading Matches | Player Journey Replay' : `${matchRows.value.length} Matches | Player Journey Replay`;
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
            v-model="searchQuery"
            :prefix-icon="Search"
            clearable
            placeholder="Search match ID, referenced file, or area"
            class="match-search"
          />
          <el-button :icon="User" @click="openPlayerStats">Player Stats</el-button>
          <el-button :icon="DataAnalysis" @click="openHeatmap">Heatmap</el-button>
        </div>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />

      <el-table
        v-else
        v-loading="loading"
        :data="filteredRows"
        row-key="id"
        height="calc(100vh - 116px)"
        size="small"
        stripe
        @row-click="openMatch"
      >
        <el-table-column prop="id" label="Match ID" min-width="330" show-overflow-tooltip />
        <el-table-column prop="entityCount" label="Entities" width="100" sortable />
        <el-table-column prop="playerCount" label="Players" width="90" sortable />
        <el-table-column prop="botCount" label="Bots" width="80" sortable />
        <el-table-column prop="fileCount" label="Files Referenced" width="150" sortable />
        <el-table-column prop="referencedFiles" label="Referenced Files" min-width="260" show-overflow-tooltip />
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
