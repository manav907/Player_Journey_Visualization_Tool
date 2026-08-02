<script setup lang="ts">
import { computed } from 'vue';
import type { ReplayIconEventName } from '../lib/replayIconStyles';
import { getReplayEventHelp } from '../lib/replayEventHelp';

const props = defineProps<{
  eventName: ReplayIconEventName;
}>();

const help = computed(() => getReplayEventHelp(props.eventName));
</script>

<template>
  <div class="event-help-tooltip-content">
    <strong class="event-help-title">{{ help.label }}</strong>

    <div class="event-help-section">
      <span class="event-help-heading">Meaning</span>
      <span>{{ help.meaning }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Attribution</span>
      <span>{{ help.attribution }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Interpretation</span>
      <span>{{ help.interpretation }}</span>
    </div>
  </div>
</template>
