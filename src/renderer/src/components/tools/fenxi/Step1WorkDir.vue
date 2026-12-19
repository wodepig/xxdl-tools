<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <section class="space-y-4">
    <div class="fx-card">
      <h3 class="fx-title">工作目录</h3>
      <p class="fx-desc">
        素材目录、req.json、.env 以及汇总输出的 result/ 都放在这个目录下，默认在数据根目录下的
        <code class="fx-code">fenxi_tools</code>。
      </p>

      <div class="fx-dir-row mt-4 flex items-end gap-2">
        <div class="min-w-0 flex-1">
          <label class="fx-label">目录路径</label>
          <input v-model="ctx.workDirInput.value" class="fx-input" placeholder="选择或输入工作目录" />
        </div>
        <button class="fx-btn" @click="ctx.pickWorkDir">选择目录</button>
        <button class="fx-btn fx-btn-primary" :disabled="ctx.busy.value" @click="ctx.applyWorkDir">保存</button>
      </div>

      <div class="mt-4 grid grid-cols-3 gap-3">
        <div class="fx-stat">
          <div class="fx-stat-label">素材目录</div>
          <div class="fx-stat-value">{{ ctx.state.value?.materialCount ?? 0 }}</div>
        </div>
        <div class="fx-stat">
          <div class="fx-stat-label">result 输出</div>
          <div class="fx-stat-value">{{ ctx.state.value?.resultCount ?? 0 }}</div>
        </div>
        <div class="fx-stat">
          <div class="fx-stat-label">.env</div>
          <div class="fx-stat-value">{{ ctx.env.value?.exists ? '已存在' : '未创建' }}</div>
        </div>
      </div>

      <div class="mt-4 flex items-center gap-2">
        <button class="fx-btn" @click="ctx.openDir()">打开工作目录</button>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          默认位置：{{ ctx.state.value?.defaultWorkDir }}
        </span>
      </div>
    </div>

    <!-- 清理目录 -->
    <div class="fx-card">
      <h3 class="fx-title">清理目录</h3>
      <p class="fx-desc">
        删除汇总输出目录 <code class="fx-code">result/</code> 与第三步创建的素材目录（整个目录一起删）。
        删除前会二次确认并列出清单；隐藏目录、<code class="fx-code">_driver</code>、
        <code class="fx-code">node_modules</code> 等保留目录不会出现在列表里。
      </p>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button class="fx-btn" @click="ctx.loadCleanTargets">刷新列表</button>
        <button class="fx-btn" :disabled="ctx.materialTargets.value.length === 0" @click="ctx.selectAllClean">
          全选 / 取消素材目录
        </button>
        <button class="fx-btn fx-btn-danger" :disabled="ctx.cleanBusy.value" @click="ctx.runClean">
          {{ ctx.cleanBusy.value ? '清理中…' : '删除选中项' }}
        </button>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          已选 {{ ctx.cleanSelected.value.size }} 项
        </span>
      </div>

      <input v-model="ctx.cleanQuery.value" class="fx-input mt-3" placeholder="搜索素材目录名" />

      <div v-if="ctx.cleanTargets.value.length === 0" class="fx-empty">没有可清理的目录</div>
      <div v-else class="fx-table-wrap mt-3">
        <table class="fx-table">
          <thead>
            <tr>
              <th style="width: 40px"></th>
              <th>目录</th>
              <th style="width: 100px">类型</th>
              <th style="width: 90px">文件数</th>
              <th style="width: 100px">大小</th>
              <th style="width: 130px">修改时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in ctx.filteredCleanTargets.value" :key="t.name">
              <td>
                <input
                  type="checkbox"
                  class="fx-check"
                  :checked="ctx.cleanSelected.value.has(t.name)"
                  @change="ctx.toggleClean(t.name)"
                />
              </td>
              <td :style="{ color: 'var(--text-primary)' }">{{ t.name }}</td>
              <td>
                <span
                  class="fx-badge"
                  :style="{
                    backgroundColor: t.kind === 'result' ? '#8b5cf618' : '#6366f118',
                    color: t.kind === 'result' ? ctx.ACCENT : '#6366f1'
                  }"
                >
                  {{ t.kind === 'result' ? '汇总输出' : '素材目录' }}
                </span>
              </td>
              <td>{{ t.fileCount }}</td>
              <td>{{ ctx.formatSize(t.bytes) }}</td>
              <td :style="{ color: 'var(--text-muted)' }">{{ ctx.formatTime(t.updatedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        v-if="ctx.cleanLast.value"
        class="mt-3 text-[12px]"
        :style="{ color: ctx.cleanLast.value.failed.length ? '#ef4444' : 'var(--text-secondary)' }"
      >
        已删除 {{ ctx.cleanLast.value.removed.length }} 项（约 {{ ctx.formatSize(ctx.cleanLast.value.freedBytes) }}）
        <span v-if="ctx.cleanLast.value.failed.length">
          ；失败 {{ ctx.cleanLast.value.failed.length }} 项：{{ ctx.cleanLast.value.failed.map((f) => f.name).join('、') }}
        </span>
      </div>
    </div>
  </section>
</template>
