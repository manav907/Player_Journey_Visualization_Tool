<script setup lang="ts">
import { computed } from 'vue';
import { getReplayEntityIcon, getReplayEventIcon, getReplayIconClasses } from '../lib/replayIconStyles';
import type { PlayerType, ReplayEventName } from '../types/replay';

const props = defineProps<{
  color?: string;
  eventName?: ReplayEventName;
  playerType?: PlayerType;
}>();

const icon = computed(() =>
  props.eventName
    ? getReplayEventIcon(props.eventName)
    : getReplayEntityIcon(props.playerType ?? 'human', props.color ?? '#64748b'),
);

const iconClasses = computed(() => getReplayIconClasses(icon.value));
const iconStyle = computed(() => ({ '--replay-icon-fill': icon.value.color }));
</script>

<template>
  <span class="replay-icon" :class="iconClasses" :style="iconStyle" aria-hidden="true">
    <span class="replay-icon-shape" />
    <span v-if="icon.glyph" class="replay-icon-symbol" />
  </span>
</template>
