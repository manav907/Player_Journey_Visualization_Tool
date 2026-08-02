import { computed, ref } from 'vue';
import type { ReplayDataset } from '../types/replay';

const dataSources = ['/data/matches.json', '/data/sample-match.json'];

const dataset = ref<ReplayDataset | null>(null);
const loading = ref(false);
const error = ref('');
let pendingLoad: Promise<void> | undefined;

export function useReplayDataset() {
  const matches = computed(() => dataset.value?.matches ?? []);

  async function loadDataset(): Promise<void> {
    if (dataset.value) {
      return;
    }

    if (pendingLoad) {
      return pendingLoad;
    }

    pendingLoad = loadFromSources().finally(() => {
      pendingLoad = undefined;
    });

    return pendingLoad;
  }

  return {
    dataset,
    matches,
    loading,
    error,
    loadDataset,
  };
}

async function loadFromSources(): Promise<void> {
  loading.value = true;
  error.value = '';
  let lastError = 'No replay data found.';

  try {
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
        return;
      } catch (caughtError) {
        lastError = caughtError instanceof Error ? caughtError.message : `Failed to load ${source}.`;
      }
    }

    error.value = lastError;
  } finally {
    loading.value = false;
  }
}
