<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowLeft } from '@element-plus/icons-vue';
import ReplayIcon from '../components/ReplayIcon.vue';
import ReplayEventHelpTooltip from '../components/ReplayEventHelpTooltip.vue';
import { getReplayEventColor, type ReplayIconEventName } from '../lib/replayIconStyles';
import { getMapStage, useMapViewport } from '../lib/useMapViewport';
import { useReplayDataset } from '../lib/useReplayDataset';
import type { MapId, ReplayEvent, ReplayEventName, ReplayMatch } from '../types/replay';

type HeatmapEventName = ReplayIconEventName;

interface DataDay {
  key: string;
  label: string;
  order: number;
}

interface HeatmapPoint {
  event: HeatmapEventName;
  px: number;
  py: number;
}

const mapSources: Record<MapId, string> = {
  AmbroseValley: new URL('../assets/minimaps/AmbroseValley_Minimap.png', import.meta.url).href,
  GrandRift: new URL('../assets/minimaps/GrandRift_Minimap.png', import.meta.url).href,
  Lockdown: new URL('../assets/minimaps/Lockdown_Minimap.jpg', import.meta.url).href,
};

const heatmapEvents: HeatmapEventName[] = ['Kill', 'Killed', 'KilledByStorm', 'Loot', 'BotKill', 'BotKilled'];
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
const { matches, loading, error, loadDataset } = useReplayDataset();
const selectedMap = ref<MapId | ''>('');
const selectedEvents = ref<HeatmapEventName[]>([...heatmapEvents]);
const selectedDayRange = ref<[number, number]>([0, 0]);
const heatmapSize = ref(1);
const heatmapBrightness = ref(100);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const stageRef = ref<HTMLElement | null>(null);
const mapImage = ref<HTMLImageElement | undefined>();

let renderFrame = 0;
let resizeObserver: ResizeObserver | undefined;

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
  padding: 0,
  minSide: 280,
});

const mapOptions = computed(() => {
  const options = new Map<MapId, string>();
  for (const match of matches.value) {
    options.set(match.mapId, match.area ?? match.mapLabel);
  }

  return [...options.entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
});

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
  if (!selectedMap.value) {
    return [];
  }

  const dateKeys = selectedDateKeys.value;
  return matches.value.filter((match) => match.mapId === selectedMap.value && matchInDateRange(match, dateKeys));
});

const heatmapPoints = computed<HeatmapPoint[]>(() => {
  const eventSet = new Set<ReplayEventName>(selectedEvents.value);
  const points: HeatmapPoint[] = [];

  for (const match of filteredMatches.value) {
    for (const event of match.events) {
      if (shouldIncludeHeatmapEvent(event) && eventSet.has(event.event)) {
        points.push({ event: event.event, px: event.px, py: event.py });
      }
    }
  }

  return points;
});

const eventCounts = computed(() => {
  const counts = Object.fromEntries(heatmapEvents.map((event) => [event, 0])) as Record<HeatmapEventName, number>;
  for (const point of heatmapPoints.value) {
    counts[point.event] += 1;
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

watchEffect(() => {
  document.title = 'Event Heatmap | Player Journey Replay';
});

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

    const maxIndex = days.length - 1;
    const [start, end] = selectedDayRange.value;
    selectedDayRange.value = [Math.min(start, maxIndex), Math.min(Math.max(end, start), maxIndex)];
    if (start === 0 && end === 0) {
      selectedDayRange.value = [0, maxIndex];
    }
  },
  { immediate: true },
);

watch(selectedMap, (mapId) => {
  resetMapViewport();
  if (!mapId) {
    mapImage.value = undefined;
    queueRender();
    return;
  }

  const image = new Image();
  image.onload = queueRender;
  image.src = mapSources[mapId];
  mapImage.value = image;
});

watch([heatmapPoints, selectedEvents, heatmapSize, heatmapBrightness], queueRender, { deep: true });

function queueRender(): void {
  cancelAnimationFrame(renderFrame);
  renderFrame = requestAnimationFrame(renderCanvas);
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
  drawHeatmap(ctx, mapArea);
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

function drawHeatmap(ctx: CanvasRenderingContext2D, area: { left: number; top: number; side: number }): void {
  const radius = Math.max(8, area.side * (heatmapSize.value / 1000));
  const alpha = clamp(heatmapBrightness.value / 100, 0.01, 1.5);
  ctx.globalCompositeOperation = 'screen';

  for (const point of heatmapPoints.value) {
    const x = area.left + (point.px / 1024) * area.side;
    const y = area.top + (point.py / 1024) * area.side;
    const color = getReplayEventColor(point.event);
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, withAlpha(color, 0.8 * alpha));
    gradient.addColorStop(0.45, withAlpha(color, 0.34 * alpha));
    gradient.addColorStop(1, `${color}00`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalCompositeOperation = 'source-over';
}

function withAlpha(color: string, alpha: number): string {
  const normalizedAlpha = Math.round(clamp(alpha, 0, 1) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${color}${normalizedAlpha}`;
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

function isHeatmapEvent(event: ReplayEvent): event is ReplayEvent & { event: HeatmapEventName } {
  return heatmapEvents.includes(event.event as HeatmapEventName);
}

function shouldIncludeHeatmapEvent(event: ReplayEvent): event is ReplayEvent & { event: HeatmapEventName } {
  if (!isHeatmapEvent(event)) {
    return false;
  }

  return event.event === 'BotKill' || event.event === 'BotKilled' || !isBotId(event.playerId);
}

function isBotId(playerId: string): boolean {
  return /^\d+$/.test(playerId);
}

function formatDateTooltip(value: number): string {
  return dataDays.value[value]?.label ?? '';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

onMounted(async () => {
  await loadDataset();
  await nextTick();

  if (stageRef.value) {
    resizeObserver = new ResizeObserver(handleMapResize);
    resizeObserver.observe(stageRef.value);
  }

  queueRender();
});

onBeforeUnmount(() => {
  clearPointerState();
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
          @wheel.prevent="handleCanvasWheel"
          @pointerdown="handleCanvasPointerDown"
          @pointermove="handleCanvasPointerMove"
          @pointerup="handleCanvasPointerEnd"
          @pointercancel="handleCanvasPointerEnd"
          @lostpointercapture="handleCanvasPointerEnd"
        />
      </div>
    </section>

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
          <el-select v-model="selectedMap" class="full-width">
            <el-option v-for="option in mapOptions" :key="option.value" :label="option.label" :value="option.value" />
          </el-select>
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label">Date Range</label>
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
          <label class="field-label">Event Types</label>
          <el-checkbox-group v-model="selectedEvents" class="event-filter-list">
            <el-checkbox v-for="eventName in heatmapEvents" :key="eventName" :value="eventName">
              <el-tooltip placement="left" :show-after="180" popper-class="event-help-tooltip-popper">
                <template #content>
                  <ReplayEventHelpTooltip :event-name="eventName" />
                </template>

                <span class="heatmap-event-option">
                  <ReplayIcon :event-name="eventName" />
                  <span>{{ eventName }}</span>
                  <span class="player-type">{{ eventCounts[eventName] }}</span>
                </span>
              </el-tooltip>
            </el-checkbox>
          </el-checkbox-group>
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label">Size</label>
            <span class="selected-count">{{ heatmapSize }}</span>
          </div>
          <el-slider v-model="heatmapSize" :min="1" :max="90" :step="1" />
        </section>

        <section class="control-block">
          <div class="block-header">
            <label class="field-label">Brightness</label>
            <span class="selected-count">{{ heatmapBrightness }}%</span>
          </div>
          <el-slider v-model="heatmapBrightness" :min="1" :max="150" :step="1" />
        </section>

        <section class="control-block match-info-block">
          <label class="field-label">Summary</label>
          <div class="match-info-grid">
            <div class="info-item">
              <span>Matches</span>
              <strong>{{ filteredMatches.length }}</strong>
            </div>
            <div class="info-item">
              <span>Events</span>
              <strong>{{ heatmapPoints.length }}</strong>
            </div>
            <div class="info-item">
              <span>Dates</span>
              <strong>{{ selectedDateLabel }}</strong>
            </div>
            <div class="info-item">
              <span>Map</span>
              <strong>{{ selectedMap }}</strong>
            </div>
          </div>
        </section>
      </template>
    </aside>
  </main>
</template>
