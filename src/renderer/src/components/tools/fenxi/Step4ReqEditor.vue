<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <section class="fx-card">
    <h3 class="fx-title">编辑 req.json</h3>
    <p class="fx-desc">
      左侧选素材目录，右侧直接改 JSON 后保存。保存前会做 JSON 校验，不合法不会落盘。
      列表右侧的 <UIcon name="i-heroicons-x-mark" size="12" /> 只把目录从清单里移除，**不会删除磁盘上的目录和
      req.json**；要真删目录请用「工作目录」步骤里的清理功能。
    </p>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button class="fx-btn" :disabled="ctx.busy.value" @click="ctx.loadMaterials">刷新</button>
      <label
        class="flex cursor-pointer items-center gap-2 text-[12px]"
        :class="{ 'fx-scope-off': ctx.lastDirs.value.length === 0 }"
        :style="{ color: 'var(--text-secondary)' }"
      >
        <input
          type="checkbox"
          class="fx-check"
          :disabled="ctx.lastDirs.value.length === 0"
          :checked="ctx.onlyLastImport.value && ctx.lastDirs.value.length > 0"
          @change="ctx.toggleScope"
        />
        只看本次导入（第三步的 {{ ctx.lastDirs.value.length }} 个目录）
      </label>
      <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
        当前列出 {{ ctx.materials.value.length }} 个
        <template v-if="ctx.lastDirs.value.length === 0">· 还没有导入记录，刷新会拿全部</template>
      </span>
    </div>

    <div class="mt-3 flex gap-3" style="height: 520px">
      <div class="flex w-64 shrink-0 flex-col">
        <input v-model="ctx.materialQuery.value" class="fx-input" placeholder="搜索目录名 / 标题" />
        <div class="fx-table-wrap mt-2 min-h-0 flex-1">
          <div v-if="ctx.filteredMaterials.value.length === 0" class="fx-empty">没有素材目录</div>
          <div
            v-for="m in ctx.filteredMaterials.value"
            :key="m.dirName"
            class="fx-list-row"
            :class="{ 'is-active': ctx.currentDir.value === m.dirName }"
          >
            <button class="fx-list-item" @click="ctx.openMaterial(m.dirName)">
              <div class="flex items-center gap-2">
                <span class="truncate text-[13px]" :style="{ color: 'var(--text-primary)' }">
                  {{ m.dirName }}
                </span>
                <UIcon
                  v-if="!m.valid"
                  name="i-heroicons-exclamation-triangle"
                  size="13"
                  style="color: #ef4444"
                />
              </div>
              <div class="truncate text-[11px]" :style="{ color: 'var(--text-muted)' }">
                {{ ctx.formatSize(m.size) }} · {{ ctx.formatTime(m.updatedAt) }}
              </div>
            </button>
            <button
              class="fx-list-del"
              title="从列表移除（不删除磁盘文件）"
              @click.stop="ctx.removeFromList(m.dirName)"
            >
              <UIcon name="i-heroicons-x-mark" size="14" />
            </button>
          </div>
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex items-center gap-2">
          <span class="truncate text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
            {{ ctx.currentDir.value ? `${ctx.currentDir.value}/req.json` : '未选择' }}
          </span>
          <span v-if="ctx.editorDirty.value" class="fx-badge" style="background-color: #f59e0b18; color: #f59e0b">
            未保存
          </span>
          <span class="ml-auto flex gap-2">
            <button class="fx-btn" :disabled="!ctx.currentDir.value" @click="ctx.formatEditor">格式化</button>
            <button class="fx-btn fx-btn-primary" :disabled="!ctx.currentDir.value || ctx.busy.value" @click="ctx.saveReq">保存</button>
          </span>
        </div>
        <textarea
          v-model="ctx.editorText.value"
          class="fx-textarea mt-2 min-h-0 flex-1"
          :placeholder="ctx.currentDir.value ? '' : '从左侧选择一个素材目录'"
          @input="ctx.editorDirty.value = true"
        ></textarea>
        <div
          v-if="ctx.editorMessage.value"
          class="mt-2 text-[12px]"
          :style="{ color: ctx.editorValid.value ? 'var(--text-muted)' : '#ef4444' }"
        >
          {{ ctx.editorMessage.value }}
        </div>
      </div>
    </div>
  </section>
</template>
