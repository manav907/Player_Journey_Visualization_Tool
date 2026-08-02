<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ArrowLeft, RefreshLeft, Select, VideoPause, VideoPlay } from '@element-plus/icons-vue';
import { drawReplay } from '../lib/replayRenderer';
import { useMapViewport } from '../lib/useMapViewport';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { MapId, ReplayEventName, ReplayMatch } from '../types/replay';

const mapSources: Record<MapId, string> = {
  AmbroseValley: new URL('../assets/minimaps/AmbroseValley_Minimap.png', import.meta.url).href,
  GrandRift: new URL('../assets/minimaps/GrandRift_Minimap.png', import.meta.url).href,
  Lockdown: new URL('../assets/minimaps/Lockdown_Minimap.jpg', import.meta.url).href,
};

const eventFilters: ReplayEventName[] = ['Kill', 'Killed', 'BotKill', 'BotKilled', 'KilledByStorm', 'Loot'];

const route = useRoute();
const router = useRouter();
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedPlayers = ref<string[]>([]);
const selectedEvents = ref<ReplayEventName[]>([...eventFilters]);
const openPlayerSections = ref(['players']);
const currentTime = ref(0);
const playbackSpeed = ref(1);
const isPlaying = ref(false);
const showHumans = ref(true);
const showBots = ref(true);
const showTrails = ref(true);
const showEvents = ref(true);
const humanTrailPointLimit = ref(80);
const botTrailPointLimit = ref(80);
const humanEventPointLimit = ref(40);
const botEventPointLimit = ref(40);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const mapImage = ref<HTMLImageElement | undefined>();

let animationFrame = 0;
let renderFrame = 0;
let lastTick = 0;
let resizeObserver: ResizeObserver | undefined;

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
const rawDurationMs = computed(() => currentMatch.value?.playback?.rawDurationMs ?? currentMatch.value?.durationMs ?? 0);
const playbackModeLabel = computed(() =>
  currentMatch.value?.playback?.mode === 'normalized-sequence' ? 'Normalized' : 'Raw timestamp',
);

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

watchEffect(() => {
  if (loading.value) {
    document.title = `Loading ${matchId.value} | Player Journey Replay`;
    return;
  }

  document.title = currentMatch.value ? `${matchId.value} | Player Journey Replay` : 'Match Not Found | Player Journey Replay';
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
    trailPointLimits: {
      human: humanTrailPointLimit.value,
      bot: botTrailPointLimit.value,
    },
    eventPointLimits: {
      human: humanEventPointLimit.value,
      bot: botEventPointLimit.value,
    },
    viewport: mapViewport.value,
  });
}

function togglePlayback(): void {
  const match = currentMatch.value;
  if (!match || match.durationMs <= 0) {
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
  queueRender();
}

function selectAllPlayers(): void {
  selectedPlayers.value = visiblePlayers.value.map((player) => player.id);
}

function formatTime(value: number): string {
  const totalSeconds = Math.floor(value / 1000);
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function formatPreciseDuration(value: number): string {
  if (value < 1000) {
    return `${Math.round(value)} ms`;
  }

  if (value < 10_000 && value % 1000 !== 0) {
    const seconds = Math.floor(value / 1000);
    const milliseconds = Math.round(value % 1000)
      .toString()
      .padStart(3, '0');
    return `${seconds}.${milliseconds} s`;
  }

  return formatTime(value);
}

function playerLabel(playerId: string): string {
  return currentMatch.value?.players.find((player) => player.id === playerId)?.label ?? playerId;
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
    selectedPlayers.value = match.players.map((player) => player.id);
    loadMapImage(match);
    queueRender();
  },
  { immediate: true },
);

watch(
  [
    currentTime,
    selectedPlayers,
    selectedEvents,
    showEvents,
    showHumans,
    showBots,
    showTrails,
    humanTrailPointLimit,
    botTrailPointLimit,
    humanEventPointLimit,
    botEventPointLimit,
  ],
  () => {
    if (!isPlaying.value) {
      queueRender();
    }
  },
  { deep: true },
);

function startPlayback(): void {
  const match = currentMatch.value;
  if (!match || match.durationMs <= 0) {
    return;
  }

  cancelAnimationFrame(animationFrame);
  if (currentTime.value >= match.durationMs) {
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

  const elapsed = Math.max(0, timestamp - lastTick) * Number(playbackSpeed.value || 1);
  lastTick = timestamp;
  const nextTime = Math.min(match.durationMs, currentTime.value + elapsed);
  currentTime.value = nextTime;
  renderCanvas();

  if (nextTime >= match.durationMs) {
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
            :class="{ 'is-panning': isPanning }"
            @wheel.prevent="handleCanvasWheel"
            @pointerdown="handleCanvasPointerDown"
            @pointermove="handleCanvasPointerMove"
            @pointerup="handleCanvasPointerEnd"
            @pointercancel="handleCanvasPointerEnd"
            @lostpointercapture="handleCanvasPointerEnd"
          />
        </div>
      </section>

      <aside class="replay-panel time-panel">
        <section class="control-block">
          <label class="field-label">Timeline</label>
          <div class="timeline side-timeline">
            <div class="transport">
              <el-button
                circle
                size="large"
                :disabled="currentMatch.durationMs <= 0"
                :icon="isPlaying ? VideoPause : VideoPlay"
                @click="togglePlayback"
              />
              <el-button circle :icon="RefreshLeft" @click="resetPlayback" />
              <el-segmented v-model="playbackSpeed" :options="[0.5, 1, 2, 4, 8, 16]" />
            </div>
            <span class="timeline-clock">{{ formatTime(currentTime) }} / {{ formatTime(currentMatch.durationMs) }}</span>
            <el-slider
              v-model="currentTime"
              :min="0"
              :max="currentMatch.durationMs"
              :step="100"
              :format-tooltip="formatTime"
              class="timeline-slider"
            />
          </div>
        </section>

        <section class="control-block event-feed-block">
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
      </aside>

      <aside class="replay-panel meta-panel">
        <section class="control-block match-side-header">
          <el-button :icon="ArrowLeft" @click="router.push({ name: 'matches' })">Matches</el-button>
          <div>
            <label class="field-label">Match</label>
            <strong>{{ matchId }}</strong>
          </div>
        </section>

        <section class="control-block compact-grid">
          <el-switch v-model="showHumans" active-text="Humans" />
          <el-switch v-model="showBots" active-text="Bots" />
          <el-switch v-model="showTrails" active-text="Trails" />
          <el-switch v-model="showEvents" active-text="Events" />
        </section>

        <section class="control-block">
          <label class="field-label">Point Limits</label>
          <div class="point-limit-controls">
            <div class="point-limit-row">
              <div class="block-header">
                <span>Human Trails</span>
                <span class="selected-count">{{ humanTrailPointLimit }}</span>
              </div>
              <el-slider v-model="humanTrailPointLimit" :min="0" :max="250" :step="1" />
            </div>
            <div class="point-limit-row">
              <div class="block-header">
                <span>Bot Trails</span>
                <span class="selected-count">{{ botTrailPointLimit }}</span>
              </div>
              <el-slider v-model="botTrailPointLimit" :min="0" :max="250" :step="1" />
            </div>
            <div class="point-limit-row">
              <div class="block-header">
                <span>Human Events</span>
                <span class="selected-count">{{ humanEventPointLimit }}</span>
              </div>
              <el-slider v-model="humanEventPointLimit" :min="0" :max="250" :step="1" />
            </div>
            <div class="point-limit-row">
              <div class="block-header">
                <span>Bot Events</span>
                <span class="selected-count">{{ botEventPointLimit }}</span>
              </div>
              <el-slider v-model="botEventPointLimit" :min="0" :max="250" :step="1" />
            </div>
          </div>
        </section>

        <section class="control-block">
          <label class="field-label">Event Types</label>
          <el-checkbox-group v-model="selectedEvents" class="event-filter-list">
            <el-checkbox v-for="eventName in eventFilters" :key="eventName" :value="eventName">
              {{ eventName }}
            </el-checkbox>
          </el-checkbox-group>
        </section>

        <section class="control-block players-collapse-block">
          <el-collapse v-model="openPlayerSections" class="side-collapse">
            <el-collapse-item name="players">
              <template #title>
                <span class="collapse-title">Players</span>
              </template>
              <div class="block-header">
                <span class="selected-count">{{ activePlayers }} selected</span>
                <el-button size="small" :icon="Select" @click="selectAllPlayers">All</el-button>
              </div>
              <el-checkbox-group v-model="selectedPlayers" class="player-list">
                <el-checkbox v-for="player in visiblePlayers" :key="player.id" :value="player.id">
                  <span class="player-option">
                    <span class="player-swatch" :style="{ backgroundColor: player.color }" />
                    <span>{{ player.label }}</span>
                    <span class="player-type">{{ player.type }}</span>
                  </span>
                </el-checkbox>
              </el-checkbox-group>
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
              <span>Playback</span>
              <strong>{{ formatTime(currentMatch.durationMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Raw ts Span</span>
              <strong>{{ formatPreciseDuration(rawDurationMs) }}</strong>
            </div>
            <div class="info-item">
              <span>Timeline</span>
              <strong>{{ playbackModeLabel }}</strong>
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
