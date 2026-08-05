<script setup lang="ts">
import { computed } from 'vue';
import { getReplayEventHelp, type ReplayEventHelpName } from '../lib/replayEventHelp';

const props = defineProps<{
  eventName: ReplayEventHelpName;
}>();

const help = computed(() => getReplayEventHelp(props.eventName));
</script>

<template>
  <div class="event-help-tooltip-content">
    <div class="event-help-title-row">
      <strong class="event-help-title">{{ help.label }}</strong>
      <span class="event-help-code">{{ help.code }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Summary</span>
      <span>{{ help.summary }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Read This As</span>
      <span>{{ help.readAs }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Do Not Assume</span>
      <span>{{ help.doNotAssume }}</span>
    </div>

    <div class="event-help-section">
      <span class="event-help-heading">Use It For</span>
      <span>{{ help.useFor }}</span>
    </div>
  </div>
</template>
