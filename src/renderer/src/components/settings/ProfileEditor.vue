<script setup lang="ts">
/**
 * 个人资料编辑器：设置页内嵌与左下角资料弹窗共用。
 * 头像在渲染层用 Canvas 压成 256×256 JPEG data URL，存 app_settings.profile。
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToast } from '../../composables/useToast'
import { fileToAvatarDataUrl, initialsOf } from '../../utils/avatar'

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ saved: [] }>()

const settingsStore = useSettingsStore()
const { notify } = useToast()

const fileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const saving = ref(false)
const avatarError = ref(false)

const draft = reactive({
  displayName: '',
  signature: '',
  avatar: null as string | null
})

function reset(): void {
  const p = settingsStore.profile.value
  draft.displayName = p.displayName
  draft.signature = p.signature
  draft.avatar = p.avatar
  avatarError.value = false
}

const dirty = computed(() => {
  const p = settingsStore.profile.value
  return (
    draft.displayName.trim() !== p.displayName ||
    draft.signature.trim() !== p.signature ||
    draft.avatar !== p.avatar
  )
})

const avatarText = computed(() => initialsOf(draft.displayName))
const canSave = computed(() => !!draft.displayName.trim() && !saving.value && !uploading.value)

function pickAvatar(): void {
  fileInput.value?.click()
}

async function onAvatarPicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || uploading.value) return
  uploading.value = true
  try {
    draft.avatar = await fileToAvatarDataUrl(file)
    avatarError.value = false
    notify('头像已更新，保存后生效')
  } catch (e) {
    notify(e instanceof Error ? e.message : '头像处理失败', 'error')
  } finally {
    uploading.value = false
  }
}

function removeAvatar(): void {
  draft.avatar = null
  avatarError.value = false
}

async function save(): Promise<void> {
  const name = draft.displayName.trim()
  if (!name || saving.value) return
  saving.value = true
  try {
    await settingsStore.setProfile({
      displayName: name.slice(0, 40),
      signature: draft.signature.trim().slice(0, 80),
      avatar: draft.avatar
    })
    notify('个人资料已保存')
    emit('saved')
  } finally {
    saving.value = false
  }
}

watch(
  () => settingsStore.profile.value,
  () => reset(),
  { deep: true }
)
onMounted(reset)
</script>

<template>
  <div class="profile-editor" :class="{ 'is-compact': compact }">
    <div class="profile-avatar-row">
      <button class="profile-avatar-preview" type="button" title="选择头像" @click="pickAvatar">
        <img
          v-if="draft.avatar && !avatarError"
          :src="draft.avatar"
          alt="头像"
          @error="avatarError = true"
        />
        <span v-else>{{ avatarText }}</span>
        <i class="profile-avatar-badge"><UIcon name="i-heroicons-camera" :size="12" /></i>
      </button>
      <div class="profile-avatar-actions">
        <p class="profile-avatar-title">头像</p>
        <p class="profile-avatar-tip">PNG / JPEG / WebP，自动裁成正方形并压缩</p>
        <div class="profile-avatar-btns">
          <button class="ds-btn sm" type="button" :disabled="uploading" @click="pickAvatar">
            {{ uploading ? '处理中…' : '上传头像' }}
          </button>
          <button v-if="draft.avatar" class="ds-btn ghost sm" type="button" @click="removeAvatar">
            移除
          </button>
        </div>
        <input
          ref="fileInput"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          class="hidden"
          @change="onAvatarPicked"
        />
      </div>
    </div>

    <label class="profile-field">
      <span>显示名称</span>
      <input
        v-model="draft.displayName"
        class="ds-input"
        maxlength="40"
        placeholder="例如：筱筱"
      />
    </label>
    <label class="profile-field">
      <span>签名 / 状态</span>
      <input
        v-model="draft.signature"
        class="ds-input"
        maxlength="80"
        placeholder="例如：专注写代码中"
      />
    </label>

    <div class="profile-preview-row">
      <span class="profile-preview-label">左下角预览</span>
      <div class="profile-preview">
        <span class="profile-preview-avatar">
          <img v-if="draft.avatar && !avatarError" :src="draft.avatar" alt="" @error="avatarError = true" />
          <span v-else>{{ avatarText }}</span>
        </span>
        <span class="profile-preview-meta">
          <b>{{ draft.displayName.trim() || '本地工作台' }}</b>
          <i>{{ draft.signature.trim() || 'offline · local' }}</i>
        </span>
      </div>
    </div>

    <div class="profile-save-row">
      <span v-if="dirty" class="profile-dirty">有未保存的修改</span>
      <button class="ds-btn primary sm" type="button" :disabled="!canSave" @click="save">
        {{ saving ? '保存中…' : '保存资料' }}
      </button>
    </div>
  </div>
</template>
