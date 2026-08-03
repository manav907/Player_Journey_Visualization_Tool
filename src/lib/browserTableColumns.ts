import { View } from '@element-plus/icons-vue';
import { ElButton } from 'element-plus';
import type { ColumnHelper } from '@tanstack/vue-table';
import { h } from 'vue';
import ReferencedFilesPopover from '../components/ReferencedFilesPopover.vue';

export interface ReferencedFilesRow {
  referencedFilePaths: string[];
  referencedFolders: string[];
}

interface ReferencedFilesColumnOptions<TRow extends ReferencedFilesRow> {
  id: string;
  header?: string;
  width?: string;
  getFileCount: (row: TRow) => number;
}

interface ViewActionColumnOptions<TRow> {
  id?: string;
  label?: string;
  width?: string;
  onClick: (row: TRow, event: MouseEvent) => void;
}

export function createReferencedFilesColumn<TRow extends ReferencedFilesRow>(
  columnHelper: ColumnHelper<TRow>,
  options: ReferencedFilesColumnOptions<TRow>,
) {
  return columnHelper.accessor((row) => options.getFileCount(row), {
    id: options.id,
    header: options.header ?? 'Files',
    cell: ({ row, getValue }) =>
      h(ReferencedFilesPopover, {
        fileCount: Number(getValue()),
        files: row.original.referencedFilePaths,
        folders: row.original.referencedFolders,
      }),
    meta: {
      width: options.width ?? '150px',
      align: 'right',
    },
  });
}

export function createViewActionColumn<TRow>(
  columnHelper: ColumnHelper<TRow>,
  options: ViewActionColumnOptions<TRow>,
) {
  return columnHelper.display({
    id: options.id ?? 'actions',
    header: '',
    enableSorting: false,
    cell: ({ row }) =>
      h(
        ElButton,
        {
          size: 'small',
          icon: View,
          onClick: (event: MouseEvent) => {
            event.stopPropagation();
            options.onClick(row.original, event);
          },
        },
        {
          default: () => options.label ?? 'View',
        },
      ),
    meta: {
      width: options.width ?? '92px',
      align: 'right',
      sticky: 'right',
      action: true,
    },
  });
}
