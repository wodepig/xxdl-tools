<script setup lang="ts">
/**
 * 项目详情「模块」Tab：模块的增删改与任务归属统计。
 *
 * 模块是任务的可选分类维度（属于项目）。删除为软删除：模块消失后，
 * 原本归属它的任务会显示为「未归属」，不会被连带删除。
 */
import { computed, reactive, ref } from 'vue'
import { useProjectStore } from '../../../stores/projectStore'
import { useToast } from '../../../composables/useToast'
import ProjectConfirmDialog from '../ProjectConfirmDialog.vue'
import type { ProjectModule, ProjectTask, ProjectPrompt } from '../../../../../shared/types/project'

const props = defineProps<{
  projectId: string | null
  modules: ProjectModule[]
  tasks: ProjectTask[]
  prompts: ProjectPrompt[]
}>()

const store = useProjectStore()
const { notify } = useToast()

const COLOR_PRESETS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#64748b']

const rows = computed(() =>
  props.modules.map((m) => {
    const taskIds = new Set(props.tasks.filter((t) => t.moduleId === m.id).map((t) => t.id))
    return {
      module: m,
      taskCount: taskIds.size,
      promptCount: props.prompts.filter((p) => taskIds.has(p.taskId)).length
    }
  })
)
const unassigned = computed(() => ({
  taskCount: props.tasks.filter((t) => !t.moduleId).length,
  promptCount: props.prompts.filter((p) => {
    const t = props.tasks.find((x) => x.id === p.taskId)
    return t ? !t.moduleId : false
  }).length
}))

// ——— 新建 ———

const creating = ref(false)
const createSaving = ref(false)
const createForm = reactive({ name: '', color: COLOR_PRESETS[0] })
function startCreate(): void {
  createForm.name = ''
  createForm.color = COLOR_PRESETS[0]
  creating.value = true
}
async function submitCreate(): Promise<void> {
  const name = createForm.name.trim()
  if (!name || createSaving.value || !props.projectId) return
  createSaving.value = true
  try {
    const res = await store.createModule({
      projectId: props.projectId,
      name,
      color: createForm.color,
      sortOrder: props.modules.length
    })
    if (res.ok) {
      notify('模块已创建')
      creating.value = false
    } else notify(res.error ?? '创建失败', 'error')
  } finally {
    createSaving.value = false
  }
}

// ——— 行内编辑 ———

const editingId = ref<string | null>(null)
const editSaving = ref(false)
const editForm = reactive({ name: '', color: COLOR_PRESETS[0] })
function startEdit(m: ProjectModule): void {
  editingId.value = m.id
  editForm.name = m.name
  editForm.color = m.color ?? COLOR_PRESETS[0]
}
async function submitEdit(): Promise<void> {
  const id = editingId.value
  const name = editForm.name.trim()
  if (!id || !name || editSaving.value) return
  editSaving.value = true
  try {
    const res = await store.updateModule(id, { name, color: editForm.color })
    if (res.ok) {
      notify('模块已更新')
      editingId.value = null
    } else notify(res.error ?? '保存失败', 'error')
  } finally {
    editSaving.value = false
  }
}

// ——— 删除 ———

const pendingRemove = ref<{ module: ProjectModule; taskCount: number } | null>(null)
const removing = ref(false)
function requestRemove(row: { module: ProjectModule; taskCount: number }): void {
  pendingRemove.value = { module: row.module, taskCount: row.taskCount }
}
async function confirmRemove(): Promise<void> {
  const target = pendingRemove.value
  if (!target || removing.value) return
  removing.value = true
  try {
    const res = await store.deleteModule(target.module.id)
    if (res.ok) {
      notify('模块已删除')
      pendingRemove.value = null
    } else notify(res.error ?? '删除失败', 'error')
  } finally {
    removing.value = false
  }
}

/** 供父级「＋ 新建」调用 */
defineExpose({ startCreate })
</script>

<template>
  <div>
    <div style="display: flex; justify-content: flex-end; margin-bottom: 12px">
      <button class="pd-btn" @click="creating ? (creating = false) : startCreate()">
        <UIcon :name="creating ? 'i-heroicons-x-mark' : 'i-heroicons-plus'" :size="14" />
        {{ creating ? '收起' : '新建模块' }}
      </button>
    </div>

    <div v-if="creating" class="pd-card pd-form-card">
      <div class="pd-card-head">
        <h3>新建模块</h3>
        <button class="pd-btn ghost sm" @click="creating = false">取消</button>
      </div>
      <div class="pd-card-body">
        <div class="pd-field" style="margin-bottom: 12px">
          <label>模块名称 *</label>
          <input
            v-model="createForm.name"
            class="pd-input"
            placeholder="例如：导航栏 / 提示词编辑器 / 数据层"
            maxlength="200"
            @keydown.enter.prevent="submitCreate"
          />
        </div>
        <div class="pd-field" style="margin-bottom: 12px">
          <label>颜色</label>
          <div class="pd-color-row">
            <button
              v-for="c in COLOR_PRESETS"
              :key="c"
              class="pd-color-dot"
              :class="{ on: createForm.color === c }"
              :style="{ background: c }"
              @click="createForm.color = c"
            />
          </div>
        </div>
        <div class="pd-form-actions">
          <button class="pd-btn" @click="creating = false">取消</button>
          <button class="pd-btn primary" :disabled="createSaving || !createForm.name.trim()" @click="submitCreate">
            创建
          </button>
        </div>
      </div>
    </div>

    <div class="pd-list">
      <div class="pd-lt-row head pd-lt-module">
        <span>模块</span>
        <span>任务</span>
        <span>提示词</span>
        <span>操作</span>
      </div>

      <div v-for="r in rows" :key="r.module.id" class="pd-lt-row pd-lt-module">
        <div class="pd-lt-first">
          <span class="pd-color-dot static" :style="{ background: r.module.color ?? 'var(--ds-text-3)' }" />
          <template v-if="editingId === r.module.id">
            <input
              v-model="editForm.name"
              class="pd-input"
              maxlength="200"
              @keydown.enter.prevent="submitEdit"
            />
            <button
              v-for="c in COLOR_PRESETS"
              :key="c"
              class="pd-color-dot sm"
              :class="{ on: editForm.color === c }"
              :style="{ background: c }"
              @click="editForm.color = c"
            />
          </template>
          <template v-else>
            <div class="pd-lt-title">{{ r.module.name }}</div>
          </template>
        </div>
        <span class="pd-due">{{ r.taskCount }}</span>
        <span class="pd-due">{{ r.promptCount }}</span>
        <div class="pd-row-acts">
          <template v-if="editingId === r.module.id">
            <button class="pd-btn ghost sm" @click="editingId = null">取消</button>
            <button class="pd-btn primary sm" :disabled="editSaving || !editForm.name.trim()" @click="submitEdit">
              保存
            </button>
          </template>
          <template v-else>
            <button class="pd-btn ghost sm" @click="startEdit(r.module)">重命名</button>
            <button class="pd-btn ghost sm danger" @click="requestRemove(r)">删除</button>
          </template>
        </div>
      </div>

      <div v-if="!rows.length" class="pd-empty">
        还没有模块。
        <div class="sub">模块用来给任务分类（可选），例如「导航栏」「编辑器」「数据层」。</div>
      </div>
    </div>

    <p v-if="unassigned.taskCount" class="pd-hint">
      另有 {{ unassigned.taskCount }} 个任务未归属模块（{{ unassigned.promptCount }} 条提示词）。
    </p>

    <ProjectConfirmDialog
      :open="!!pendingRemove"
      title="删除模块"
      :message="`删除后「${pendingRemove?.module.name ?? ''}」下的 ${pendingRemove?.taskCount ?? 0} 个任务会变为未归属（任务与提示词本身不受影响）。确定删除吗？`"
      confirm-text="确认删除"
      danger
      :loading="removing"
      @close="pendingRemove = null"
      @confirm="confirmRemove"
    />
  </div>
</template>
