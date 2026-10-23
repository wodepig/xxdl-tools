<script setup lang="ts">
/**
 * 快捷短语 —— 全局快捷键管理
 *
 * 全局快捷键由主进程用 globalShortcut 注册，在别的软件里按下也能触发，
 * 所以这里只负责「录什么键 + 绑到哪条短语」，真正的注册结果由主进程返回。
 */
import { ref, watch, onBeforeUnmount, nextTick } from 'vue'
import type {
  QuickPhraseHotkeyView,
  QuickPhraseItem
} from '../../../../../shared/types/quick-phrase'
import { ipcClient } from '../../../ipc/client'

const props = defineProps<{
  open: boolean
  /** 当前分组，新增绑定时只能绑当前分组的短语 */
  groupId: string
  groupName: string
  items: QuickPhraseItem[]
  /** 打开时预选的短语（从列表的行内按钮进来时带上） */
  initialItemId?: string
}>()

const emit = defineEmits<{
  close: []
  saved: []
}>()

const bindings = ref<QuickPhraseHotkeyView[]>([])
const failed = ref<string[]>([])
const loading = ref(false)
const errorMsg = ref('')
const saving = ref(false)

/** 新增区：选中的短语 */
const targetItemId = ref('')
/** 录到的按键（Electron accelerator 原样） */
const recorded = ref('')
const recording = ref(false)
/** 只按下修饰键时的临时提示 */
const pendingMods = ref('')

async function load(): Promise<void> {
  loading.value = true
  errorMsg.value = ''
  const res = await ipcClient.quickPhrase.listHotkeys()
  loading.value = false
  if (res.ok) {
    bindings.value = res.bindings
    failed.value = res.failed
  } else {
    errorMsg.value = res.error || '读取失败'
  }
}

watch(
  () => props.open,
  (v) => {
    if (!v) return
    recorded.value = ''
    pendingMods.value = ''
    recording.value = false
    errorMsg.value = ''
    // 预选优先，其次当前分组第一条
    if (props.initialItemId && props.items.some((i) => i.id === props.initialItemId)) {
      targetItemId.value = props.initialItemId
    } else if (!targetItemId.value && props.items.length > 0) {
      targetItemId.value = props.items[0]?.id ?? ''
    }
    void load()
  }
)

// ——— 录制 ———

/** 用 e.code 而非 e.key：物理键位，不受输入法与大小写影响 */
function keyFromEvent(e: KeyboardEvent): string | null {
  const code = e.code
  const digit = /^Digit(\d)$/.exec(code)
  if (digit) return digit[1]
  const letter = /^Key([A-Z])$/.exec(code)
  if (letter) return letter[1]
  const fn = /^F(\d{1,2})$/.exec(code)
  if (fn) return code
  return null
}

function modsFromEvent(e: KeyboardEvent): string[] {
  const out: string[] = []
  if (e.ctrlKey || e.metaKey) out.push('Ctrl')
  if (e.altKey) out.push('Alt')
  if (e.shiftKey) out.push('Shift')
  return out
}

/**
 * 组合成主进程认识的 accelerator。
 * 顺序必须与主进程 parseAccelerator 的输出一致：CommandOrControl + Alt + Shift + 主键
 */
function acceleratorFromEvent(e: KeyboardEvent): string | null {
  const key = keyFromEvent(e)
  if (!key) return null
  if (!e.ctrlKey && !e.metaKey && !e.altKey) return null
  const out: string[] = []
  if (e.ctrlKey || e.metaKey) out.push('CommandOrControl')
  if (e.altKey) out.push('Alt')
  if (e.shiftKey) out.push('Shift')
  out.push(key)
  return out.join('+')
}

function onRecordKeydown(e: KeyboardEvent): void {
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') {
    recorded.value = ''
    pendingMods.value = ''
    return
  }
  const acc = acceleratorFromEvent(e)
  if (!acc) {
    // 只按了修饰键，或主键不支持：先给个提示，等下一个键
    const mods = modsFromEvent(e)
    pendingMods.value = mods.length > 0 ? `${mods.join('+')} + …` : '不支持这个键，请用字母 / 数字 / F1-F12'
    return
  }
  recorded.value = acc
  pendingMods.value = ''
  errorMsg.value = ''
}

const recordInputRef = ref<HTMLInputElement | null>(null)

function startRecord(): void {
  recording.value = true
  recorded.value = ''
  pendingMods.value = ''
  errorMsg.value = ''
  // 切换到录制态后 input 是新元素，必须等 DOM 更新再聚焦
  void nextTick(() => {
    recordInputRef.value?.focus()
  })
}

function stopRecord(): void {
  recording.value = false
  pendingMods.value = ''
}

/** 展示用：CommandOrControl+Shift+1 → Ctrl+Shift+1 */
function displayOf(acc: string): string {
  return acc.split('+').map((p) => (p === 'CommandOrControl' ? 'Ctrl' : p)).join('+')
}

// ——— 操作 ———

async function saveBinding(): Promise<void> {
  if (!recorded.value) {
    errorMsg.value = '请先按下要绑定的组合键'
    return
  }
  if (!targetItemId.value) {
    errorMsg.value = '请选择要绑定的短语'
    return
  }
  saving.value = true
  errorMsg.value = ''
  const res = await ipcClient.quickPhrase.setHotkey({
    accelerator: recorded.value,
    groupId: props.groupId,
    itemId: targetItemId.value
  })
  saving.value = false
  if (!res.ok) {
    errorMsg.value = res.error || '绑定失败'
    return
  }
  recorded.value = ''
  recording.value = false
  await load()
  emit('saved')
}

async function removeBinding(acc: string): Promise<void> {
  const res = await ipcClient.quickPhrase.removeHotkey({ accelerator: acc })
  if (!res.ok) {
    errorMsg.value = res.error || '解绑失败'
    return
  }
  await load()
  emit('saved')
}

async function toggleBinding(b: QuickPhraseHotkeyView): Promise<void> {
  const res = await ipcClient.quickPhrase.toggleHotkey({
    accelerator: b.accelerator,
    enabled: !b.enabled
  })
  if (!res.ok) {
    errorMsg.value = res.error || '切换失败'
    return
  }
  await load()
  emit('saved')
}

/** 该按键已经绑了别的短语时提示 */
function conflictOf(acc: string): QuickPhraseHotkeyView | undefined {
  if (!acc) return undefined
  return bindings.value.find((b) => b.accelerator === acc)
}

onBeforeUnmount(() => {
  recording.value = false
})
</script>

<style scoped>
.hk-card {
  background-color: var(--bg-card);
  border-color: var(--border);
}
.hk-label {
  display: block;
  margin-bottom: 6px;
  font-size: 11px;
  color: var(--text-secondary);
}
.hk-input {
  width: 100%;
  border-radius: 8px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  color: var(--text-primary);
  padding: 6px 10px;
  font-size: 12px;
  outline: none;
}
.hk-input:focus {
  border-color: #6366f1;
}
.hk-kbd {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background-color: var(--bg-base);
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}
</style>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-[70] flex items-center justify-center"
    style="background-color: rgba(0, 0, 0, 0.5)"
    @click.self="emit('close')"
  >
    <div class="hk-card w-[620px] max-w-[92vw] rounded-2xl border p-5 shadow-2xl">
      <div class="mb-3 flex items-center justify-between">
        <h3 class="text-sm font-semibold" style="color: var(--text-primary)">
          快捷键绑定
        </h3>
        <UButton variant="ghost" color="neutral" size="sm" square icon="i-heroicons-x-mark" @click="emit('close')" />
      </div>

      <p class="mb-4 text-[11px] leading-relaxed" style="color: var(--text-muted)">
        绑定后为<strong style="color: var(--text-secondary)">全局快捷键</strong>：在微信、浏览器等任意软件里按下，
        都会直接把短语复制到剪贴板（变量会当场解析），再到目标位置粘贴即可。
        会占用该组合键原本的功能，比如浏览器的 Ctrl+1 切换标签页。
      </p>

      <!-- 已有绑定 -->
      <div class="mb-4">
        <div class="mb-2 flex items-center justify-between">
          <span class="text-[11px]" style="color: var(--text-secondary)">
            已绑定 {{ bindings.length }} 个
          </span>
          <UButton
            variant="ghost"
            color="neutral"
            size="xs"
            icon="i-heroicons-arrow-path"
            :loading="loading"
            @click="load"
          >
            刷新
          </UButton>
        </div>

        <div
          class="max-h-[220px] overflow-y-auto rounded-xl border"
          :style="{ borderColor: 'var(--border)' }"
        >
          <div v-if="bindings.length === 0" class="px-3 py-6 text-center">
            <UIcon name="i-heroicons-command-line" size="28" class="mx-auto opacity-30" />
            <p class="mt-2 text-[11px]" style="color: var(--text-muted)">还没有绑定任何快捷键</p>
          </div>

          <div
            v-for="b in bindings"
            :key="b.accelerator"
            class="group flex items-center gap-3 border-b px-3 py-2 last:border-b-0"
            :style="{ borderColor: 'var(--border)' }"
          >
            <span class="hk-kbd">{{ b.label }}</span>

            <div class="min-w-0 flex-1">
              <div class="truncate text-[12px]" style="color: var(--text-primary)">
                {{ b.itemTitle || '(标题未知)' }}
              </div>
              <div class="truncate text-[11px]" style="color: var(--text-muted)">
                {{ b.groupName || '(分组已删除)' }}
              </div>
            </div>

            <span
              v-if="!b.exists"
              class="flex items-center gap-1 text-[11px]"
              style="color: #ef4444"
              title="绑定的短语已被删除，不会触发"
            >
              <UIcon name="i-heroicons-exclamation-triangle" size="13" />
              已失效
            </span>
            <span
              v-else-if="b.enabled && !b.registered"
              class="flex items-center gap-1 text-[11px]"
              style="color: #f59e0b"
              title="注册失败，可能被其它程序占用"
            >
              <UIcon name="i-heroicons-exclamation-triangle" size="13" />
              被占用
            </span>

            <label class="flex shrink-0 items-center gap-1 text-[11px] cursor-pointer select-none" style="color: var(--text-secondary)">
              <input
                type="checkbox"
                :checked="b.enabled"
                class="cursor-pointer"
                @change="toggleBinding(b)"
              />
              启用
            </label>

            <UButton
              variant="ghost"
              color="error"
              size="xs"
              square
              icon="i-heroicons-trash"
              title="解绑"
              class="shrink-0 opacity-0 group-hover:opacity-100"
              @click="removeBinding(b.accelerator)"
            />
          </div>
        </div>

        <p
          v-if="failed.length > 0"
          class="mt-2 text-[11px]"
          style="color: #f59e0b"
        >
          注册失败（可能被系统或其它程序占用）：{{ failed.map(displayOf).join('、') }}
        </p>
      </div>

      <!-- 新增绑定 -->
      <div class="rounded-xl border p-3" :style="{ borderColor: 'var(--border)' }">
        <div class="mb-3">
          <label class="hk-label">要绑定的短语（当前分组：{{ groupName || '未选择' }}）</label>
          <select v-model="targetItemId" class="hk-input cursor-pointer">
            <option v-for="i in items" :key="i.id" :value="i.id">
              {{ i.title || '(无标题)' }}
            </option>
          </select>
        </div>

        <div>
          <label class="hk-label">按下组合键（支持字母 / 数字 / F1-F12，须带 Ctrl 或 Alt）</label>
          <input
            v-if="recording"
            ref="recordInputRef"
            :value="recorded ? displayOf(recorded) : pendingMods || '请按键…'"
            readonly
            class="hk-input cursor-pointer text-center"
            style="border-color: #6366f1"
            @keydown="onRecordKeydown"
            @blur="stopRecord"
          />
          <input
            v-else
            :value="recorded ? displayOf(recorded) : ''"
            readonly
            placeholder="点击这里开始录制"
            class="hk-input cursor-pointer"
            @focus="startRecord"
          />
          <button
            v-if="recording"
            class="mt-1 text-[11px] underline"
            style="color: var(--text-muted)"
            @click="stopRecord"
          >
            取消录制（Esc）
          </button>
        </div>

        <p
          v-if="conflictOf(recorded)"
          class="mt-2 text-[11px]"
          style="color: #f59e0b"
        >
          {{ displayOf(recorded) }} 当前绑定着「{{ conflictOf(recorded)?.itemTitle }}」，保存后会覆盖
        </p>

        <p v-if="errorMsg" class="mt-2 text-[11px]" style="color: #ef4444">{{ errorMsg }}</p>

        <div class="mt-3 flex justify-end gap-2">
          <UButton variant="ghost" color="neutral" size="sm" @click="emit('close')">关闭</UButton>
          <UButton
            size="sm"
            icon="i-heroicons-check"
            :loading="saving"
            :disabled="!recorded || !targetItemId"
            @click="saveBinding"
          >
            保存绑定
          </UButton>
        </div>
      </div>
    </div>
  </div>
</template>
