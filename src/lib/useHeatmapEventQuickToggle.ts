import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  getReplayHeatmapFilterLabel,
  isReplayHeatmapFilterName,
  type ReplayHeatmapFilterName,
} from './replayHeatmap';

interface HeatmapEventQuickToggleOptions {
  enabled?: () => boolean;
  initialEvent?: ReplayHeatmapFilterName;
  initialPreviousEvent?: ReplayHeatmapFilterName;
}

export function useHeatmapEventQuickToggle(options: HeatmapEventQuickToggleOptions = {}) {
  const initialEvent = options.initialEvent ?? 'CombatZones';
  const initialPreviousEvent = options.initialPreviousEvent ?? 'Loot';
  const selectedHeatmapEvent = ref<ReplayHeatmapFilterName>(initialEvent);
  const previousHeatmapEvent = ref<ReplayHeatmapFilterName | undefined>(
    initialPreviousEvent === initialEvent ? undefined : initialPreviousEvent,
  );

  const canQuickToggleHeatmapEvent = computed(
    () => Boolean(previousHeatmapEvent.value) && previousHeatmapEvent.value !== selectedHeatmapEvent.value,
  );
  const quickToggleHeatmapLabel = computed(() =>
    previousHeatmapEvent.value
      ? `Switch to ${getReplayHeatmapFilterLabel(previousHeatmapEvent.value)} (T)`
      : 'Select another event type first',
  );

  function selectHeatmapEvent(value: unknown): void {
    if (!isReplayHeatmapFilterName(value) || value === selectedHeatmapEvent.value) {
      return;
    }

    previousHeatmapEvent.value = selectedHeatmapEvent.value;
    selectedHeatmapEvent.value = value;
  }

  function togglePreviousHeatmapEvent(): void {
    if (options.enabled && !options.enabled()) {
      return;
    }

    const previousEvent = previousHeatmapEvent.value;
    if (!previousEvent || previousEvent === selectedHeatmapEvent.value) {
      return;
    }

    previousHeatmapEvent.value = selectedHeatmapEvent.value;
    selectedHeatmapEvent.value = previousEvent;
  }

  function handleQuickToggleKey(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.key.toLowerCase() !== 't' ||
      isEditableKeyboardTarget(event.target)
    ) {
      return;
    }

    if (!canQuickToggleHeatmapEvent.value || (options.enabled && !options.enabled())) {
      return;
    }

    event.preventDefault();
    togglePreviousHeatmapEvent();
  }

  onMounted(() => {
    document.addEventListener('keydown', handleQuickToggleKey);
  });

  onBeforeUnmount(() => {
    document.removeEventListener('keydown', handleQuickToggleKey);
  });

  return {
    selectedHeatmapEvent,
    previousHeatmapEvent,
    canQuickToggleHeatmapEvent,
    quickToggleHeatmapLabel,
    selectHeatmapEvent,
    togglePreviousHeatmapEvent,
  };
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }

  if (!(target instanceof HTMLInputElement)) {
    return false;
  }

  return !['button', 'checkbox', 'radio', 'range', 'reset', 'submit'].includes(target.type);
}
