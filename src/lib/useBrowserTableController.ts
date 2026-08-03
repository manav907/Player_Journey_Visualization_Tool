import { ref } from 'vue';
import type { OnChangeFn, SortingState, Table as TanStackTable } from '@tanstack/vue-table';
import { beginDevUiTrace, flushTraceToPaint, measureWithTrace, type DevUiTrace, type TraceData } from './devUiTrace';

interface TraceMeasurement {
  key: string;
  label: string;
  measure: () => unknown;
}

interface BrowserTableControllerOptions {
  tracePrefix: string;
  getTable: () => TanStackTable<any>;
  getFilteredCount: () => number;
  getFlushData?: () => TraceData;
  getTraceMeasurements?: () => TraceMeasurement[];
}

export function useBrowserTableController(options: BrowserTableControllerOptions) {
  const draftSearchQuery = ref('');
  const appliedSearchQuery = ref('');
  const sorting = ref<SortingState>([]);

  function beginTrace(action: string, data?: TraceData): DevUiTrace {
    return beginDevUiTrace(`${options.tracePrefix}.${action}`, data);
  }

  const onSortingChange: OnChangeFn<SortingState> = (updater) => {
    sorting.value = typeof updater === 'function' ? updater(sorting.value) : updater;
  };

  async function finalizeTrace(trace: DevUiTrace, flushData?: TraceData, endData?: TraceData): Promise<void> {
    const payload: TraceData = {
      filteredCount: measureWithTrace(trace, 'evaluate filtered rows', () => options.getFilteredCount()),
      sortedCount: measureWithTrace(trace, 'evaluate sorted row model', () => options.getTable().getRowModel().rows.length),
      ...(options.getFlushData?.() ?? {}),
    };

    for (const measurement of options.getTraceMeasurements?.() ?? []) {
      payload[measurement.key] = measureWithTrace(trace, measurement.label, measurement.measure);
    }

    if (flushData) {
      Object.assign(payload, flushData);
    }

    await flushTraceToPaint(trace, payload);
    trace?.end({
      sorting: sorting.value,
      ...(endData ?? {}),
    });
  }

  async function commitSearch(reason: 'enter' | 'clear'): Promise<void> {
    const trace = beginTrace('search', {
      reason,
      draftQuery: draftSearchQuery.value,
      previousQuery: appliedSearchQuery.value,
    });

    try {
      appliedSearchQuery.value = draftSearchQuery.value;
      trace?.step('applied search query', {
        appliedQuery: appliedSearchQuery.value,
      });
      await finalizeTrace(trace);
    } catch (error) {
      trace?.fail(error);
      throw error;
    }
  }

  async function applySearch(): Promise<void> {
    await commitSearch('enter');
  }

  async function handleSearchClear(): Promise<void> {
    draftSearchQuery.value = '';
    await commitSearch('clear');
  }

  async function handleSort(columnId: string): Promise<void> {
    const trace = beginTrace('sort', {
      columnId,
      beforeSorting: sorting.value,
    });

    const column = options.getTable().getColumn(columnId);
    if (!column) {
      trace?.end({
        reason: 'column-missing',
      });
      return;
    }

    try {
      const direction = column.getIsSorted();
      trace?.step('resolved current sort direction', {
        direction,
      });

      if (direction === 'asc') {
        column.toggleSorting(true, false);
        trace?.step('toggled to desc');
        await finalizeTrace(trace);
        return;
      }

      if (direction === 'desc') {
        column.toggleSorting(false, false);
        trace?.step('toggled to asc');
        await finalizeTrace(trace);
        return;
      }

      const firstSortDesc = column.getFirstSortDir() === 'desc';
      trace?.step('resolved first sort direction', {
        firstSortDesc,
      });
      column.toggleSorting(firstSortDesc, false);
      trace?.step('applied initial sort');
      await finalizeTrace(trace);
    } catch (error) {
      trace?.fail(error);
      throw error;
    }
  }

  return {
    draftSearchQuery,
    appliedSearchQuery,
    sorting,
    beginTrace,
    onSortingChange,
    finalizeTrace,
    applySearch,
    handleSearchClear,
    handleSort,
  };
}
