<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CaretBottom, CaretTop } from '@element-plus/icons-vue';
import { FlexRender, type Table as TanStackTable } from '@tanstack/vue-table';
import { logDevClick } from '../lib/devUiTrace';

interface TableColumnMeta {
  align?: 'left' | 'center' | 'right';
  class?: string;
  headerClass?: string;
  cellClass?: string;
  wrap?: boolean;
  monospace?: boolean;
  sticky?: 'right';
  width?: string;
  minWidth?: string;
  maxWidth?: string;
  action?: boolean;
}

const props = withDefaults(
  defineProps<{
    table: TanStackTable<any>;
    emptyLabel?: string;
    rowClickable?: boolean;
    virtualizeRows?: boolean;
    virtualizationThreshold?: number;
    estimatedRowHeight?: number;
    rowOverscan?: number;
  }>(),
  {
    emptyLabel: 'No rows found.',
    rowClickable: false,
    virtualizeRows: true,
    virtualizationThreshold: 100,
    estimatedRowHeight: 44,
    rowOverscan: 8,
  },
);

const emit = defineEmits<{
  'row-click': [row: any];
  'sort-request': [columnId: string];
}>();

const headerGroups = computed(() => props.table.getHeaderGroups());
const rows = computed(() => props.table.getRowModel().rows);
const leafColumnCount = computed(() => props.table.getVisibleLeafColumns().length);
const scrollContainer = ref<HTMLDivElement | null>(null);
const sampleRowElement = ref<HTMLTableRowElement | null>(null);
const viewportHeight = ref(0);
const scrollTop = ref(0);
const measuredRowHeight = ref(props.estimatedRowHeight);

const activeViewportHeight = computed(() =>
  viewportHeight.value > 0 ? viewportHeight.value : props.estimatedRowHeight * 12,
);
const activeRowHeight = computed(() => Math.max(1, measuredRowHeight.value || props.estimatedRowHeight));
const shouldVirtualize = computed(() => props.virtualizeRows && rows.value.length >= props.virtualizationThreshold);
const maxScrollTop = computed(() =>
  Math.max(0, rows.value.length * activeRowHeight.value - activeViewportHeight.value),
);
const effectiveScrollTop = computed(() => Math.min(scrollTop.value, maxScrollTop.value));
const visibleRowStart = computed(() => {
  if (!shouldVirtualize.value) {
    return 0;
  }

  return Math.max(0, Math.floor(effectiveScrollTop.value / activeRowHeight.value) - props.rowOverscan);
});
const visibleRowEnd = computed(() => {
  if (!shouldVirtualize.value) {
    return rows.value.length;
  }

  return Math.min(
    rows.value.length,
    Math.ceil((effectiveScrollTop.value + activeViewportHeight.value) / activeRowHeight.value) + props.rowOverscan,
  );
});
const visibleRows = computed(() => rows.value.slice(visibleRowStart.value, visibleRowEnd.value));
const topSpacerHeight = computed(() =>
  shouldVirtualize.value ? visibleRowStart.value * activeRowHeight.value : 0,
);
const bottomSpacerHeight = computed(() =>
  shouldVirtualize.value ? Math.max(0, (rows.value.length - visibleRowEnd.value) * activeRowHeight.value) : 0,
);

let resizeObserver: ResizeObserver | null = null;

function getColumnMeta(columnLike: { columnDef: { meta?: unknown } }): TableColumnMeta {
  return (columnLike.columnDef.meta ?? {}) as TableColumnMeta;
}

function getColumnStyle(columnLike: { columnDef: { meta?: unknown } }): Record<string, string> {
  const meta = getColumnMeta(columnLike);

  return {
    ...(meta.width ? { width: meta.width } : {}),
    ...(meta.minWidth ? { minWidth: meta.minWidth } : {}),
    ...(meta.maxWidth ? { maxWidth: meta.maxWidth } : {}),
  };
}

function getSharedColumnClasses(columnLike: { columnDef: { meta?: unknown } }): string[] {
  const meta = getColumnMeta(columnLike);

  return [
    meta.align ? `is-${meta.align}` : '',
    meta.wrap ? 'is-wrap' : '',
    meta.monospace ? 'is-monospace' : '',
    meta.sticky === 'right' ? 'is-sticky-right' : '',
    meta.action ? 'is-action' : '',
    meta.class ?? '',
  ].filter(Boolean);
}

function getHeaderClasses(header: { column: { columnDef: { meta?: unknown } } }): string[] {
  const meta = getColumnMeta(header.column);

  return [...getSharedColumnClasses(header.column), meta.headerClass ?? ''].filter(Boolean);
}

function getCellClasses(cell: { column: { columnDef: { meta?: unknown } } }): string[] {
  const meta = getColumnMeta(cell.column);

  return [...getSharedColumnClasses(cell.column), meta.cellClass ?? ''].filter(Boolean);
}

function getSortState(column: { getIsSorted: () => false | 'asc' | 'desc' }): 'none' | 'asc' | 'desc' {
  const state = column.getIsSorted();
  return state === 'asc' || state === 'desc' ? state : 'none';
}

function requestSort(columnId: string, event: MouseEvent | KeyboardEvent): void {
  logDevClick('table.sort-request', event, { columnId });
  emit('sort-request', columnId);
}

function handleRowClick(row: any, event: MouseEvent): void {
  if (!props.rowClickable) {
    return;
  }

  logDevClick('table.row-click', event, { rowId: row.id });
  emit('row-click', row.original);
}

function syncViewportMetrics(): void {
  if (!scrollContainer.value) {
    return;
  }

  viewportHeight.value = scrollContainer.value.clientHeight;
  scrollTop.value = scrollContainer.value.scrollTop;
}

function handleScroll(event: Event): void {
  const target = event.currentTarget;
  if (!(target instanceof HTMLDivElement)) {
    return;
  }

  scrollTop.value = target.scrollTop;
}

function measureSampleRow(): void {
  if (!sampleRowElement.value) {
    return;
  }

  const nextHeight = Math.round(sampleRowElement.value.getBoundingClientRect().height);
  if (nextHeight > 0) {
    measuredRowHeight.value = nextHeight;
  }
}

function setSampleRowElement(
  element: Element | { $el?: Element } | null,
  _refs?: Record<string, unknown>,
): void {
  sampleRowElement.value = element instanceof HTMLTableRowElement ? element : null;
  measureSampleRow();
}

function getAbsoluteRowIndex(localIndex: number): number {
  return shouldVirtualize.value ? visibleRowStart.value + localIndex : localIndex;
}

function getRowClasses(localIndex: number): string[] {
  return [getAbsoluteRowIndex(localIndex) % 2 === 0 ? 'is-odd' : 'is-even'];
}

onMounted(() => {
  syncViewportMetrics();

  if (typeof ResizeObserver !== 'undefined' && scrollContainer.value) {
    resizeObserver = new ResizeObserver(() => {
      syncViewportMetrics();
    });
    resizeObserver.observe(scrollContainer.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
});

watch(
  () => [rows.value.length, shouldVirtualize.value],
  async () => {
    await nextTick();
    syncViewportMetrics();
    measureSampleRow();
  },
  { flush: 'post' },
);
</script>

<template>
  <section class="tanstack-table-shell" :class="{ 'is-row-clickable': rowClickable }">
    <div ref="scrollContainer" class="tanstack-table-scroll" @scroll="handleScroll">
      <table class="tanstack-table">
        <thead>
          <tr v-for="headerGroup in headerGroups" :key="headerGroup.id">
            <th
              v-for="header in headerGroup.headers"
              :key="header.id"
              class="tanstack-header-cell"
              :class="getHeaderClasses(header)"
              :style="getColumnStyle(header.column)"
              :aria-sort="
                header.column.getCanSort()
                  ? getSortState(header.column) === 'asc'
                    ? 'ascending'
                    : getSortState(header.column) === 'desc'
                      ? 'descending'
                      : 'none'
                  : undefined
              "
              scope="col"
            >
              <button
                v-if="!header.isPlaceholder && header.column.getCanSort()"
                type="button"
                class="tanstack-sort-button"
                @click.prevent="requestSort(header.column.id, $event)"
                @keydown.enter.prevent="
                  requestSort(header.column.id, $event);
                "
                @keydown.space.prevent="
                  requestSort(header.column.id, $event);
                "
              >
                <span class="tanstack-sort-label">
                  <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
                </span>
                <span class="tanstack-sort-indicator" :data-state="getSortState(header.column)" aria-hidden="true">
                  <CaretTop class="sort-chevron is-top" />
                  <CaretBottom class="sort-chevron is-bottom" />
                </span>
              </button>
              <div v-else-if="!header.isPlaceholder" class="tanstack-header-label">
                <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
              </div>
            </th>
          </tr>
        </thead>
        <tbody v-if="rows.length">
          <tr v-if="shouldVirtualize && topSpacerHeight > 0" class="tanstack-spacer-row" aria-hidden="true">
            <td
              class="tanstack-spacer-cell"
              :colspan="leafColumnCount"
              :style="{ height: `${topSpacerHeight}px` }"
            />
          </tr>
          <tr
            v-for="(row, localIndex) in visibleRows"
            :key="row.id"
            class="tanstack-row"
            :class="getRowClasses(localIndex)"
            :ref="localIndex === 0 ? setSampleRowElement : undefined"
            @click="handleRowClick(row, $event)"
          >
            <td
              v-for="cell in row.getVisibleCells()"
              :key="cell.id"
              class="tanstack-body-cell"
              :class="getCellClasses(cell)"
              :style="getColumnStyle(cell.column)"
            >
              <div class="tanstack-cell-content">
                <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
              </div>
            </td>
          </tr>
          <tr v-if="shouldVirtualize && bottomSpacerHeight > 0" class="tanstack-spacer-row" aria-hidden="true">
            <td
              class="tanstack-spacer-cell"
              :colspan="leafColumnCount"
              :style="{ height: `${bottomSpacerHeight}px` }"
            />
          </tr>
        </tbody>
        <tbody v-else>
          <tr>
            <td class="tanstack-empty-cell" :colspan="leafColumnCount">{{ emptyLabel }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
