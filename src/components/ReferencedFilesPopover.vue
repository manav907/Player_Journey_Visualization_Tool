<script setup lang="ts">
import { computed } from 'vue';
import { FolderOpened } from '@element-plus/icons-vue';
import { groupReferencedFiles } from '../lib/referencedFiles';

const props = defineProps<{
  fileCount: number;
  files: string[];
  folders?: string[];
}>();

const groupedFiles = computed(() => groupReferencedFiles(props.files, props.folders ?? []));
const triggerLabel = computed(() => (props.fileCount === 1 ? '1 file' : `${props.fileCount} files`));
</script>

<template>
  <div class="referenced-files-cell" @click.stop>
    <span class="referenced-files-count">{{ fileCount }}</span>

    <el-popover
      trigger="click"
      placement="left-start"
      :width="420"
      popper-class="referenced-files-popper"
    >
      <template #reference>
        <el-button size="small" text :icon="FolderOpened" @click.stop>
          Files
        </el-button>
      </template>

      <div class="referenced-files-popover">
        <div class="referenced-files-popover-header">
          <strong>{{ triggerLabel }}</strong>
          <span v-if="!groupedFiles.hasFileNames" class="referenced-files-note">folder-only metadata</span>
        </div>

        <div v-if="groupedFiles.groups.length" class="referenced-files-groups">
          <section
            v-for="group in groupedFiles.groups"
            :key="group.folder"
            class="referenced-files-group"
          >
            <strong class="referenced-files-folder">{{ group.folder }}</strong>

            <ul v-if="group.files.length" class="referenced-files-list">
              <li v-for="fileName in group.files" :key="`${group.folder}/${fileName}`" class="referenced-files-item">
                {{ fileName }}
              </li>
            </ul>
          </section>
        </div>

        <div v-else class="referenced-files-empty">No referenced files available.</div>
      </div>
    </el-popover>
  </div>
</template>
