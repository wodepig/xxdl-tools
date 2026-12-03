<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <section class="fx-card">
    <h3 class="fx-title">导入清单</h3>
    <p class="fx-desc">
      清单格式：<code class="fx-code">[{"&lt;指标id&gt;":"&lt;中文名&gt;"}, ...]</code
      >。解析后按中文名在工作目录下建素材目录，并写一份 req.json。
    </p>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <button class="fx-btn" @click="ctx.pickListFile">选择清单文件</button>
      <button class="fx-btn" @click="ctx.parseFromText">解析粘贴内容</button>
      <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
        {{ ctx.listFilePath.value || '未选择文件' }}
      </span>
    </div>

    <textarea
      v-model="ctx.listText.value"
      class="fx-textarea mt-3"
      style="height: 120px"
      placeholder='也可以直接粘贴，例如：[{"95721095973957632":"往年销售量情况统计"}]'
    ></textarea>

    <div v-if="ctx.parseResult.value" class="mt-4">
      <div class="mb-2 flex items-center justify-between">
        <span class="text-[13px] font-medium" :style="{ color: 'var(--text-primary)' }">
          解析结果 {{ ctx.parseResult.value.entries.length }} 条（来源：{{ ctx.parseResult.value.source }}）
        </span>
        <button class="fx-btn" @click="ctx.toggleAll">全选 / 取消</button>
      </div>

      <div class="fx-table-wrap">
        <table class="fx-table">
          <thead>
            <tr>
              <th style="width: 40px"></th>
              <th style="width: 200px">指标 id</th>
              <th>目录名</th>
              <th style="width: 100px">状态</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="entry in ctx.parseResult.value.entries"
              :key="`${entry.id}|${entry.name}`"
              :class="{ 'is-disabled': entry.status === 'invalid' || entry.status === 'reserved' }"
            >
              <td>
                <input
                  v-if="entry.status === 'new' || entry.status === 'exists'"
                  type="checkbox"
                  class="fx-check"
                  :checked="ctx.selectedIds.value.has(`${entry.id}|${entry.name}`)"
                  @change="ctx.toggleEntry(entry)"
                />
              </td>
              <td class="fx-mono">{{ entry.id || '—' }}</td>
              <td>{{ entry.name || '—' }}</td>
              <td>
                <span
                  class="fx-badge"
                  :style="{
                    backgroundColor:
                      entry.status === 'new'
                        ? '#8b5cf618'
                        : entry.status === 'exists'
                          ? '#6366f118'
                          : '#ef444418',
                    color:
                      entry.status === 'new'
                        ? ctx.ACCENT
                        : entry.status === 'exists'
                          ? '#6366f1'
                          : '#ef4444'
                  }"
                >
                  {{ ctx.STATUS_TEXT[entry.status] }}
                </span>
              </td>
              <td :style="{ color: 'var(--text-muted)' }">{{ entry.message }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-3">
        <label class="flex items-center gap-2 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
          <input v-model="ctx.forceOverwrite.value" type="checkbox" class="fx-check" />
          已存在 req.json 时覆盖
        </label>
        <button class="fx-btn fx-btn-primary" :disabled="ctx.busy.value" @click="ctx.createMaterials">创建目录</button>
        <button class="fx-btn" @click="ctx.openDir()">打开工作目录</button>
      </div>

      <div v-if="ctx.createResult.value" class="mt-3 text-[12px]" :style="{ color: 'var(--text-secondary)' }">
        新建 {{ ctx.createResult.value.created }} / 跳过 {{ ctx.createResult.value.skipped }} / 失败
        {{ ctx.createResult.value.failed.length }}
        <span v-if="ctx.createResult.value.failed.length" :style="{ color: '#ef4444' }">
          （{{ ctx.createResult.value.failed.map((f) => f.name).join('、') }}）
        </span>
      </div>
    </div>
  </section>
</template>
