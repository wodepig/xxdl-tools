<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <section class="flex h-full min-h-0 flex-col gap-4">
    <div class="fx-card shrink-0">
      <h3 class="fx-title">输出配置</h3>
      <p class="fx-desc">
        汇总完成后，<code class="fx-code">result/</code> 里除了每个素材各自的
        <code class="fx-code">&lt;结果名&gt;.json</code>，还会写一份汇总对照表，文件名在这里配置。
      </p>

      <div class="mt-3 flex items-end gap-2">
        <div class="min-w-0 flex-1">
          <label class="fx-label">汇总文件名（result/ 下）</label>
          <input v-model="ctx.mapFileNameInput.value" class="fx-input" placeholder="fenxi_tools.json" />
        </div>
        <button class="fx-btn fx-btn-primary" :disabled="ctx.busy.value" @click="ctx.saveOutputConfig">保存</button>
      </div>
      <div class="mt-2 break-all text-[11px]" :style="{ color: 'var(--text-muted)' }">
        当前：{{ ctx.workDir.value }}/result/{{ ctx.state.value?.config.mapFileName || 'fenxi_tools.json' }}
      </div>
    </div>

    <div class="fx-card" :class="{ 'fx-summary-card': ctx.summaryRows.value.length > 0 }">
      <h3 class="fx-title">汇总输出</h3>
      <p class="fx-desc">
        按目录名查 <code class="fx-code">seentao_course_task</code> 拿 task_id，复制 req.json 到
        <code class="fx-code">result/</code>，做占位符替换（数据集ID / 数据集PUID / 故事板id / storyUid
        等），并写出对照表。汇总范围跟随第四步的清单（在第四步被移除的目录不会参与），可随时切换。
      </p>

      <div class="mt-3 flex flex-wrap items-center gap-2">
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
          只汇总本次清单的目录
        </label>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          汇总范围：{{ ctx.summaryScope.value }}
        </span>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">匹配方式</span>
        <button
          class="fx-mode"
          :class="{ 'is-on': ctx.defaultMatchMode.value === 'exact' }"
          :disabled="ctx.summarizing.value"
          @click="ctx.chooseMatchMode('exact')"
        >
          全部精准
        </button>
        <button
          class="fx-mode"
          :class="{ 'is-on': ctx.defaultMatchMode.value === 'fuzzy' }"
          :disabled="ctx.summarizing.value"
          @click="ctx.chooseMatchMode('fuzzy')"
        >
          全部模糊
        </button>
        <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">
          模糊为 task_name LIKE %值%；单行可在表格里单独切换
        </span>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button class="fx-btn" :disabled="ctx.summarizing.value" @click="ctx.previewSummary">
          {{ ctx.summarizing.value ? '处理中…' : '扫描并查库' }}
        </button>
        <button
          class="fx-btn fx-btn-primary"
          :disabled="ctx.summarizing.value || ctx.summaryRows.value.length === 0"
          @click="ctx.runSummary"
        >
          执行汇总输出
        </button>
        <button class="fx-btn" @click="ctx.openDir('result')">打开 result 目录</button>
        <button
          class="fx-btn fx-btn-danger"
          :disabled="ctx.busy.value || (ctx.state.value?.resultCount ?? 0) === 0"
          @click="ctx.cleanResultOnly"
        >
          清空 result 目录
        </button>
      </div>

      <div v-if="ctx.summaryRows.value.length > 0" class="fx-table-wrap fx-table-fill mt-3">
        <table class="fx-table fx-table-edit">
          <thead>
            <tr>
              <th style="width: 34px">#</th>
              <th style="width: 340px">查询参数（可改 / 精准·模糊）</th>
              <th style="width: 80px">状态</th>
              <th style="width: 300px">命中多条时点选</th>
              <th style="width: 220px">输出文件名（可改）</th>
              <th style="min-width: 170px">说明</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in ctx.summaryRows.value" :key="row.dirName" :title="row.dirName">
              <td :style="{ color: 'var(--text-muted)' }">{{ row.index }}</td>
              <td>
                <div class="fx-edit-cell">
                  <input
                    class="fx-input fx-input-sm"
                    :value="row.queryParam ?? ''"
                    placeholder="填 task_name"
                    :title="`素材目录：${row.dirName}`"
                    :disabled="ctx.summarizing.value"
                    @input="ctx.setQueryParam(row, $event)"
                    @blur="ctx.onQueryBlur(row)"
                    @keyup.enter="ctx.requeryRow(row)"
                  />
                  <button
                    class="fx-mini"
                    :disabled="ctx.summarizing.value"
                    :title="`重新查询「${row.dirName}」`"
                    @click="ctx.requeryRow(row)"
                  >
                    <UIcon
                      :name="ctx.requeryingDir.value === row.dirName ? 'i-heroicons-arrow-path' : 'i-heroicons-magnifying-glass'"
                      size="14"
                      :class="{ 'fx-spin': ctx.requeryingDir.value === row.dirName }"
                    />
                  </button>
                  <button
                    v-if="row.queryEdited"
                    class="fx-mini"
                    :disabled="ctx.summarizing.value"
                    title="还原成目录名推断的值"
                    @click="ctx.resetQueryParam(row)"
                  >
                    <UIcon name="i-heroicons-arrow-uturn-left" size="14" />
                  </button>
                  <button
                    class="fx-mode"
                    :class="{ 'is-on': row.matchMode === 'fuzzy' }"
                    :disabled="ctx.summarizing.value"
                    :title="
                      row.matchMode === 'fuzzy'
                        ? '当前模糊查询：task_name LIKE %值%，点击切回精准'
                        : '当前精准查询：task_name = 值，点击切成模糊'
                    "
                    @click="ctx.toggleMatchMode(row)"
                  >
                    {{ row.matchMode === 'fuzzy' ? '模糊' : '精准' }}
                  </button>
                </div>
              </td>
              <td>
                <span
                  class="fx-badge"
                  :style="{
                    backgroundColor:
                      row.status === 'multiple' && row.pickedId
                        ? '#8b5cf618'
                        : ctx.statusColor(row.status).bg,
                    color:
                      row.status === 'multiple' && row.pickedId
                        ? ctx.ACCENT
                        : ctx.statusColor(row.status).fg
                  }"
                >
                  {{
                    row.status === 'multiple' && row.pickedId
                      ? '已选择'
                      : ctx.SUMMARY_STATUS_TEXT[row.status]
                  }}
                </span>
              </td>
              <td>
                <div v-if="row.candidates.length > 0" class="fx-cands">
                  <button
                    v-for="c in row.candidates"
                    :key="String(c.id)"
                    class="fx-cand"
                    :class="{ 'is-picked': row.pickedId === String(c.id) }"
                    :disabled="ctx.summarizing.value"
                    :title="`选择这条：${c.task_id}`"
                    @click="ctx.pickCandidate(row, String(c.id))"
                  >
                    <UIcon
                      :name="
                        row.pickedId === String(c.id)
                          ? 'i-heroicons-check-circle-solid'
                          : 'i-heroicons-circle'
                      "
                      size="13"
                    />
                    <span class="fx-cand-id">{{ c.task_id }}</span>
                    <span class="fx-cand-name">{{ c.task_name }}</span>
                  </button>
                </div>
                <span v-else :style="{ color: 'var(--text-muted)' }">—</span>
              </td>
              <td>
                <div class="fx-edit-cell">
                  <input
                    class="fx-input fx-input-sm"
                    :value="row.outputName"
                    :placeholder="ctx.rowResultName(row)"
                    :disabled="ctx.summarizing.value"
                    @input="ctx.setOutputName(row, $event)"
                  />
                  <span class="text-[11px]" :style="{ color: 'var(--text-muted)' }">.json</span>
                </div>
                <div v-if="row.outputFile" class="fx-mono mt-1 truncate" :style="{ color: '#10b981' }">
                  → {{ row.outputFile }}
                </div>
              </td>
              <td :style="{ color: 'var(--text-muted)' }" class="fx-msg">{{ row.message }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="ctx.summaryResult.value" class="mt-3 rounded-lg border p-3 text-[12px]" :style="{ borderColor: 'var(--border)' }">
        <div :style="{ color: 'var(--text-primary)' }">
          输出 {{ ctx.summaryResult.value.stats.ok }} / 未找到 {{ ctx.summaryResult.value.stats.notFound }} / 待选择
          {{ ctx.summaryResult.value.stats.multiple }} / 跳过 {{ ctx.summaryResult.value.stats.skipped }} / 异常
          {{ ctx.summaryResult.value.stats.error }}
        </div>
        <div class="break-all" :style="{ color: 'var(--text-muted)' }">
          对照表：{{ ctx.summaryResult.value.mapFile }}
        </div>
      </div>
    </div>
  </section>
</template>
