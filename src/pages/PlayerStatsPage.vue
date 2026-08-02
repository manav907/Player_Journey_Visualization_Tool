<script setup lang="ts">
import { computed, onMounted, ref, watch, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowLeft, Search, View } from '@element-plus/icons-vue';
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
}

const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedMap = ref<MapId | ''>('');
const selectedMatchId = ref('');
const selectedPlayerType = ref<PlayerTypeFilter>('human');
const searchQuery = ref('');

const mapOptions = computed(() => {
  const options = new Map<MapId, string>();
  for (const match of matches.value) {
    options.set(match.mapId, match.area ?? match.mapLabel);
  }

  return [...options.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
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
    } else {
      row.observedMs = Math.max(0, row.lastSeenMs - row.firstSeenMs);
    }
  }

  return rows.sort((a, b) => {
    const areaOrder = a.area.localeCompare(b.area);
    if (areaOrder !== 0) {
      return areaOrder;
    }

    const matchOrder = a.matchId.localeCompare(b.matchId);
    if (matchOrder !== 0) {
      return matchOrder;
    }

    return a.playerLabel.localeCompare(b.playerLabel);
  });
});

const filteredRows = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();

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

    if (!query) {
      return true;
    }

    return (
      row.playerId.toLowerCase().includes(query) ||
      row.playerLabel.toLowerCase().includes(query) ||
      row.matchId.toLowerCase().includes(query) ||
      row.area.toLowerCase().includes(query)
    );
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
  return {
    rowId: `${match.id}:${player.id}`,
    matchId: match.id,
    mapId: match.mapId,
    area: match.area ?? match.mapLabel,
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
    filesReferenced: match.source?.fileCount ?? match.players.length,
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

function openMatch(row: PlayerStatsRow): void {
  router.push({ name: 'match-detail', params: { matchId: row.matchId } });
}

function formatTime(value: number): string {
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

onMounted(() => {
  loadDataset();
});
</script>

<template>
  <main class="player-stats-page">
    <section class="stats-browser">
      <div class="match-browser-header">
        <div>
          <label class="field-label">Player Stats</label>
          <strong>{{ summary.rows }} player-match rows</strong>
        </div>
        <div class="match-browser-actions">
          <el-button :icon="ArrowLeft" @click="router.push({ name: 'matches' })">Matches</el-button>
        </div>
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />

      <template v-else>
        <section class="stats-controls">
          <el-select v-model="selectedMap" clearable placeholder="All maps" class="stats-filter">
            <el-option label="All maps" value="" />
            <el-option v-for="option in mapOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>

          <el-select
            v-model="selectedMatchId"
            filterable
            clearable
            placeholder="All matches"
            class="stats-match-filter"
          >
            <el-option label="All matches" value="" />
            <el-option
              v-for="option in matchOptions"
              :key="option.value"
              :label="option.label"
              :value="option.value"
            />
          </el-select>

          <el-radio-group v-model="selectedPlayerType">
            <el-radio-button value="human">Humans</el-radio-button>
            <el-radio-button value="bot">Bots</el-radio-button>
            <el-radio-button value="all">All</el-radio-button>
          </el-radio-group>

          <el-input
            v-model="searchQuery"
            :prefix-icon="Search"
            clearable
            placeholder="Search player, match, or map"
            class="stats-search"
          />
        </section>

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

        <el-table
          v-loading="loading"
          :data="filteredRows"
          row-key="rowId"
          height="calc(100vh - 244px)"
          size="small"
          stripe
          class="stats-table"
          @row-click="openMatch"
        >
          <el-table-column prop="playerLabel" label="Player" min-width="150" show-overflow-tooltip sortable />
          <el-table-column prop="playerType" label="Type" width="94" sortable>
            <template #default="{ row }">
              <el-tag :type="row.playerType === 'human' ? 'success' : 'info'" size="small">
                {{ row.playerType }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="area" label="Map" width="150" show-overflow-tooltip sortable />
          <el-table-column prop="matchId" label="Match ID" min-width="330" show-overflow-tooltip sortable />
          <el-table-column prop="kills" label="Kills" width="86" sortable />
          <el-table-column prop="deaths" label="Deaths" width="92" sortable />
          <el-table-column prop="botKills" label="Bot Kills" width="106" sortable />
          <el-table-column prop="botDeaths" label="Bot Deaths" width="116" sortable />
          <el-table-column prop="stormDeaths" label="Storm" width="92" sortable />
          <el-table-column prop="lootEvents" label="Loot" width="86" sortable />
          <el-table-column prop="positionSamples" label="Positions" width="112" sortable />
          <el-table-column prop="totalEvents" label="Events" width="96" sortable />
          <el-table-column prop="observedMs" label="Observed" width="112" sortable>
            <template #default="{ row }">
              {{ formatTime(row.observedMs) }}
            </template>
          </el-table-column>
          <el-table-column prop="filesReferenced" label="Files" width="82" sortable />
          <el-table-column label="" width="92" fixed="right">
            <template #default="{ row }">
              <el-button size="small" :icon="View" @click.stop="openMatch(row)">View</el-button>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </section>
  </main>
</template>
