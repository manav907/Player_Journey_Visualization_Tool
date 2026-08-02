<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { RefreshLeft, Select, VideoPause, VideoPlay } from '@element-plus/icons-vue';
import { drawReplay } from './lib/replayRenderer';
import type { MapId, ReplayDataset, ReplayEventName, ReplayMatch } from './types/replay';

interface MatchTableRow {
  match: ReplayMatch;
  id: string;
  playerCount: number;
  botCount: number;
  fileCount: number;
  folders: string;
  area: string;
}

const mapSources: Record<MapId, string> = {
  AmbroseValley: new URL('assets/minimaps/AmbroseValley_Minimap.png', import.meta.url).href,
  GrandRift: new URL('assets/minimaps/GrandRift_Minimap.png', import.meta.url).href,
  Lockdown: new URL('assets/minimaps/Lockdown_Minimap.jpg', import.meta.url).href,
};

const dataSources = ['/data/matches.json', '/data/sample-match.json'];
const eventFilters: ReplayEventName[] = ['Kill', 'Killed', 'BotKill', 'BotKilled', 'KilledByStorm', 'Loot'];

const dataset = ref<ReplayDataset | null>(null);
const selectedMatchId = ref('');
const selectedPlayers = ref<string[]>([]);
const selectedEvents = ref<ReplayEventName[]>([...eventFilters]);
const currentTime = ref(0);
const playbackSpeed = ref(1);
const isPlaying = ref(false);
const showHumans = ref(true);
const showBots = ref(true);
const showTrails = ref(true);
const showEvents = ref(true);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const mapImage = ref<HTMLImageElement | undefined>();

let animationFrame = 0;
let renderFrame = 0;
let lastTick = 0;
let resizeObserver: ResizeObserver | undefined;

const matches = computed(() => dataset.value?.matches ?? []);
const currentMatch = computed(() => matches.value.find((match) => match.id === selectedMatchId.value));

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

const visiblePlayers = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  return match.players.filter((player) => {
    if (player.type === 'human') {
      return showHumans.value;
    }

    return showBots.value;
  });
});

const selectedPlayerSet = computed(() => {
  const visibleIds = new Set(visiblePlayers.value.map((player) => player.id));
  return new Set(selectedPlayers.value.filter((id) => visibleIds.has(id)));
});

const selectedEventSet = computed(() => new Set(selectedEvents.value));

const eventFeed = computed(() => {
  const match = currentMatch.value;
  if (!match) {
    return [];
  }

  return match.events
    .filter(
      (event) =>
        !event.event.endsWith('Position') &&
        event.t <= currentTime.value &&
        selectedPlayerSet.value.has(event.playerId) &&
        selectedEventSet.value.has(event.event),
    )
    .sort((a, b) => b.t - a.t)
    .slice(0, 10);
});

const activePlayers = computed(() => selectedPlayerSet.value.size);

async function loadDataset(): Promise<void> {
  let lastError = 'No replay data found.';

  for (const source of dataSources) {
    try {
      const response = await fetch(source, { cache: 'no-store' });
      if (!response.ok) {
        lastError = `Failed to load ${source}: ${response.status}`;
        continue;
      }

      const loadedDataset = (await response.json()) as ReplayDataset;
      if (!loadedDataset.matches.length) {
        lastError = `${source} did not include any matches.`;
        continue;
      }

      dataset.value = loadedDataset;
      selectedMatchId.value = loadedDataset.matches[0]?.id ?? '';
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : `Failed to load ${source}.`;
    }
  }

  ElMessage.error(lastError);
}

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
  });
}

function togglePlayback(): void {
  const match = currentMatch.value;
  if (!match) {
    return;
  }

  if (currentTime.value >= match.durationMs) {
    currentTime.value = 0;
  }

  isPlaying.value = !isPlaying.value;
}

function resetPlayback(): void {
  currentTime.value = 0;
  isPlaying.value = false;
}

function selectAllPlayers(): void {
  selectedPlayers.value = visiblePlayers.value.map((player) => player.id);
}

function selectMatch(row: MatchTableRow): void {
  selectedMatchId.value = row.id;
}

function matchRowClassName({ row }: { row: MatchTableRow }): string {
  return row.id === selectedMatchId.value ? 'selected-match-row' : '';
}

function tick(timestamp: number): void {
  const match = currentMatch.value;
  if (!isPlaying.value || !match) {
    return;
  }

  if (!lastTick) {
    lastTick = timestamp;
  }

  const elapsed = (timestamp - lastTick) * playbackSpeed.value;
  lastTick = timestamp;
  currentTime.value = Math.min(match.durationMs, currentTime.value + elapsed);

  if (currentTime.value >= match.durationMs) {
    isPlaying.value = false;
    return;
  }

  animationFrame = requestAnimationFrame(tick);
}

function formatTime(value: number): string {
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function playerLabel(playerId: string): string {
  return currentMatch.value?.players.find((player) => player.id === playerId)?.label ?? playerId;
}

watch(currentMatch, (match) => {
  if (!match) {
    return;
  }

  currentTime.value = 0;
  isPlaying.value = false;
  selectedPlayers.value = match.players.map((player) => player.id);
  loadMapImage(match);
  queueRender();
});

watch(
  [currentTime, selectedPlayers, selectedEvents, showEvents, showHumans, showBots, showTrails],
  () => queueRender(),
  { deep: true },
);

watch(isPlaying, (playing) => {
  cancelAnimationFrame(animationFrame);
  lastTick = 0;
  if (playing) {
    animationFrame = requestAnimationFrame(tick);
  }
});

onMounted(async () => {
  await loadDataset();
  await nextTick();

  if (stageRef.value) {
    resizeObserver = new ResizeObserver(queueRender);
    resizeObserver.observe(stageRef.value);
  }

  queueRender();
});

onBeforeUnmount(() => {
  cancelAnimationFrame(animationFrame);
  cancelAnimationFrame(renderFrame);
  resizeObserver?.disconnect();
});
</script>

<template>
  <el-container class="app-shell">
    <el-header class="topbar">
      <div class="brand">
        <h1>Player Journey Replay</h1>
        <span v-if="currentMatch">{{ currentMatch.id }}</span>
      </div>
      <div v-if="currentMatch" class="top-metrics">
        <span>{{ activePlayers }} selected</span>
        <span>{{ currentMatch.events.length }} events</span>
        <span>{{ formatTime(currentTime) }} / {{ formatTime(currentMatch.durationMs) }}</span>
      </div>
    </el-header>

    <section class="match-browser">
      <div class="match-browser-header">
        <div>
          <label class="field-label">Match Selection</label>
          <strong>{{ matchRows.length }} matches available</strong>
        </div>
        <span v-if="currentMatch" class="selected-match-summary">Selected: {{ currentMatch.id }}</span>
      </div>

      <el-table
        :data="matchRows"
        row-key="id"
        height="260"
        size="small"
        stripe
        highlight-current-row
        :row-class-name="matchRowClassName"
        @row-click="selectMatch"
      >
        <el-table-column prop="id" label="Match ID" min-width="310" show-overflow-tooltip />
        <el-table-column prop="playerCount" label="Players" width="90" sortable />
        <el-table-column prop="botCount" label="Bots" width="80" sortable />
        <el-table-column prop="fileCount" label="Files Referenced" width="140" sortable />
        <el-table-column prop="folders" label="Folder Name" min-width="160" show-overflow-tooltip />
        <el-table-column prop="area" label="Area" width="150" show-overflow-tooltip />
      </el-table>
    </section>

    <el-container class="workspace">
      <el-aside width="320px" class="side-panel">
        <section class="control-block compact-grid">
          <el-switch v-model="showHumans" active-text="Humans" />
          <el-switch v-model="showBots" active-text="Bots" />
          <el-switch v-model="showTrails" active-text="Trails" />
          <el-switch v-model="showEvents" active-text="Events" />
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label">Players</label>
            <el-button size="small" :icon="Select" @click="selectAllPlayers">All</el-button>
          </div>
          <el-checkbox-group v-model="selectedPlayers" class="player-list">
            <el-checkbox v-for="player in visiblePlayers" :key="player.id" :label="player.id">
              <span class="player-option">
                <span class="player-swatch" :style="{ backgroundColor: player.color }" />
                <span>{{ player.label }}</span>
                <span class="player-type">{{ player.type }}</span>
              </span>
            </el-checkbox>
          </el-checkbox-group>
        </section>

        <section class="control-block">
          <label class="field-label">Event Types</label>
          <el-checkbox-group v-model="selectedEvents" class="event-filter-list">
            <el-checkbox v-for="eventName in eventFilters" :key="eventName" :label="eventName">
              {{ eventName }}
            </el-checkbox>
          </el-checkbox-group>
        </section>
      </el-aside>

      <el-main class="stage-column">
        <div ref="stageRef" class="stage-frame">
          <canvas ref="canvasRef" class="replay-canvas" />
        </div>

        <section v-if="currentMatch" class="timeline">
          <div class="transport">
            <el-button circle size="large" :icon="isPlaying ? VideoPause : VideoPlay" @click="togglePlayback" />
            <el-button circle :icon="RefreshLeft" @click="resetPlayback" />
            <el-segmented v-model="playbackSpeed" :options="[0.5, 1, 2, 4]" />
          </div>
          <el-slider
            v-model="currentTime"
            :min="0"
            :max="currentMatch.durationMs"
            :step="500"
            :format-tooltip="formatTime"
            class="timeline-slider"
          />
        </section>
      </el-main>

      <el-aside width="320px" class="side-panel event-panel">
        <section class="control-block">
          <label class="field-label">Event Feed</label>
          <div class="event-list">
            <div v-for="event in eventFeed" :key="`${event.playerId}-${event.t}-${event.event}`" class="event-row">
              <span class="event-time">{{ formatTime(event.t) }}</span>
              <span class="event-name">{{ event.event }}</span>
              <span class="event-player">{{ playerLabel(event.playerId) }}</span>
            </div>
            <div v-if="eventFeed.length === 0" class="empty-state">No events at this time.</div>
          </div>
        </section>
      </el-aside>
    </el-container>
  </el-container>
</template>
