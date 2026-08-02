<script setup lang="ts">
import { computed } from 'vue';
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
  }>(),
  {
    emptyLabel: 'No rows found.',
    rowClickable: false,
  },
);

const emit = defineEmits<{
  'row-click': [row: any];
  'sort-request': [columnId: string];
}>();

const headerGroups = computed(() => props.table.getHeaderGroups());
const rows = computed(() => props.table.getRowModel().rows);
const leafColumnCount = computed(() => props.table.getVisibleLeafColumns().length);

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
</script>

<template>
  <section class="tanstack-table-shell" :class="{ 'is-row-clickable': rowClickable }">
    <div class="tanstack-table-scroll">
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
          <tr
            v-for="row in rows"
            :key="row.id"
            class="tanstack-row"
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
