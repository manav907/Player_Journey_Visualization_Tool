<script setup lang="ts">
import { computed, useSlots } from 'vue';

const props = defineProps<{
  pageClass: string;
  title: string;
  subtitle: string;
  error?: string | null;
  variant?: 'matches' | 'stats';
}>();

const slots = useSlots();

const browserClasses = computed(() => [
  'dataset-browser',
  props.variant ? `is-${props.variant}` : '',
]);
const hasActions = computed(() => Boolean(slots.actions));
const hasControls = computed(() => Boolean(slots.controls));
</script>

<template>
  <main :class="pageClass">
    <section :class="browserClasses">
      <div class="dataset-browser-toolbar">
        <div class="dataset-browser-header">
          <div>
            <label class="field-label">{{ title }}</label>
            <strong>{{ subtitle }}</strong>
          </div>
          <div v-if="hasActions" class="dataset-browser-actions">
            <slot name="actions" />
          </div>
        </div>

        <slot v-if="hasControls && !error" name="controls" />
      </div>

      <el-alert v-if="error" :title="error" type="error" show-icon :closable="false" />

      <template v-else>
        <slot name="summary" />
        <slot />
      </template>
    </section>
  </main>
</template>
