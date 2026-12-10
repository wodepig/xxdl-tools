<script setup lang="ts">
/* global __APP_VERSION__ */
/**
 * 资料编辑器：设置页内嵌与左下角资料弹窗共用。
 * 头像在渲染层用 Canvas 压成 256×256 JPEG data URL，存 app_settings.profile。
 *
 * 两组身份：
 *  - 工作台资料：左上角品牌头像 + 名称（无头像回退 </> logo）
 *  - 个人资料：左下角个人头像 + 显示名称 + 签名
 */
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useToast } from '../../composables/useToast'
import { fileToAvatarDataUrl, initialsOf } from '../../utils/avatar'

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ saved: [] }>()

const settingsStore = useSettingsStore()
const { notify } = useToast()
const appVersion = __APP_VERSION__

const fileInput = ref<HTMLInputElement | null>(null)
const workspaceFileInput = ref<HTMLInputElement | null>(null)
const uploading = ref(false)
const workspaceUploading = ref(false)
const saving = ref(false)
const avatarError = ref(false)
const workspaceAvatarError = ref(false)

const draft = reactive({
  displayName: '',
  signature: '',
  avatar: null as string | null,
  workspaceName: '',
  workspaceAvatar: null as string | null
})

function reset(): void {
  const p = settingsStore.profile.value
  draft.displayName = p.displayName
  draft.signature = p.signature
  draft.avatar = p.avatar
  draft.workspaceName = p.workspaceName
  draft.workspaceAvatar = p.workspaceAvatar
  avatarError.value = false
  workspaceAvatarError.value = false
}

const dirty = computed(() => {
  const p = settingsStore.profile.value
  return (
    draft.displayName.trim() !== p.displayName ||
    draft.signature.trim() !== p.signature ||
    draft.avatar !== p.avatar ||
    draft.workspaceName.trim() !== p.workspaceName ||
    draft.workspaceAvatar !== p.workspaceAvatar
  )
})

const avatarText = computed(() => initialsOf(draft.displayName))
const canSave = computed(
  () =>
    !!draft.displayName.trim() &&
    !!draft.workspaceName.trim() &&
    !saving.value &&
    !uploading.value &&
    !workspaceUploading.value
)

function pickAvatar(): void {
  fileInput.value?.click()
}
function pickWorkspaceAvatar(): void {
  workspaceFileInput.value?.click()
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
    notify('个人头像已更新，保存后生效')
  } catch (e) {
    notify(e instanceof Error ? e.message : '头像处理失败', 'error')
  } finally {
    uploading.value = false
  }
}

async function onWorkspaceAvatarPicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || workspaceUploading.value) return
  workspaceUploading.value = true
  try {
    draft.workspaceAvatar = await fileToAvatarDataUrl(file)
    workspaceAvatarError.value = false
    notify('工作台头像已更新，保存后生效')
  } catch (e) {
    notify(e instanceof Error ? e.message : '头像处理失败', 'error')
  } finally {
    workspaceUploading.value = false
  }
}

function removeAvatar(): void {
  draft.avatar = null
  avatarError.value = false
}
function removeWorkspaceAvatar(): void {
  draft.workspaceAvatar = null
  workspaceAvatarError.value = false
}

async function save(): Promise<void> {
  const name = draft.displayName.trim()
  const workspaceName = draft.workspaceName.trim()
  if (!name || !workspaceName || saving.value) return
  saving.value = true
  try {
    await settingsStore.setProfile({
      displayName: name.slice(0, 40),
      signature: draft.signature.trim().slice(0, 80),
      avatar: draft.avatar,
      workspaceName: workspaceName.slice(0, 40),
      workspaceAvatar: draft.workspaceAvatar
    })
    notify('资料已保存')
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
    <div class="profile-group">
      <div class="profile-group-title">
        工作台资料
        <span>左上角品牌</span>
      </div>
      <div class="profile-avatar-row">
        <button class="profile-avatar-preview" type="button" title="选择工作台头像" @click="pickWorkspaceAvatar">
          <img
            v-if="draft.workspaceAvatar && !workspaceAvatarError"
            :src="draft.workspaceAvatar"
            alt="工作台头像"
            @error="workspaceAvatarError = true"
          />
          <span v-else class="profile-brand-fallback">&lt;/&gt;</span>
          <i class="profile-avatar-badge"><UIcon name="i-heroicons-camera" :size="12" /></i>
        </button>
        <div class="profile-avatar-actions">
          <p class="profile-avatar-title">工作台头像</p>
          <p class="profile-avatar-tip">不设置时使用 &lt;/&gt; 品牌 logo</p>
          <div class="profile-avatar-btns">
            <button class="ds-btn sm" type="button" :disabled="workspaceUploading" @click="pickWorkspaceAvatar">
              {{ workspaceUploading ? '处理中…' : '上传头像' }}
            </button>
            <button
              v-if="draft.workspaceAvatar"
              class="ds-btn ghost sm"
              type="button"
              @click="removeWorkspaceAvatar"
            >
              移除
            </button>
          </div>
          <input
            ref="workspaceFileInput"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            class="hidden"
            @change="onWorkspaceAvatarPicked"
          />
        </div>
      </div>
      <label class="profile-field">
        <span>工作台名称</span>
        <input
          v-model="draft.workspaceName"
          class="ds-input"
          maxlength="40"
          placeholder="例如：工作台"
        />
      </label>
      <div class="profile-preview-row">
        <span class="profile-preview-label">左上角预览</span>
        <div class="profile-preview">
          <span class="profile-preview-avatar profile-preview-brand">
            <img
              v-if="draft.workspaceAvatar && !workspaceAvatarError"
              :src="draft.workspaceAvatar"
              alt=""
              @error="workspaceAvatarError = true"
            />
            <span v-else>&lt;/&gt;</span>
          </span>
          <span class="profile-preview-meta">
            <b>{{ draft.workspaceName.trim() || '工作台' }}</b>
            <i>v{{ appVersion }} · workspace</i>
          </span>
        </div>
      </div>
    </div>

    <div class="profile-group">
      <div class="profile-group-title">
        个人资料
        <span>左下角</span>
      </div>
      <div class="profile-avatar-row">
        <button class="profile-avatar-preview" type="button" title="选择个人头像" @click="pickAvatar">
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
          <p class="profile-avatar-title">个人头像</p>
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
    </div>

    <div class="profile-save-row">
      <span v-if="dirty" class="profile-dirty">有未保存的修改</span>
      <button class="ds-btn primary sm" type="button" :disabled="!canSave" @click="save">
        {{ saving ? '保存中…' : '保存资料' }}
      </button>
    </div>
  </div>
</template>
