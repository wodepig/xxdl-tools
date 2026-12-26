<script setup lang="ts">
/** 通用图标选择器：固定精选图标目录、分类、中文关键词/英文名搜索、点选即时更新预览。 */
import { computed, nextTick, ref, watch } from 'vue'
import { isIconName } from '../../../../shared/icons'
import { resolveIcon } from '../../utils/icons'
import { ICON_CATALOG_SECTIONS, searchIconCatalog, type CatalogIcon } from '../../utils/iconCatalog'
import { initialsOfName, projectIconStyle } from '../../utils/projectVisuals'

const props = withDefaults(
  defineProps<{
    open: boolean
    modelValue?: string | null
    color?: string | null
    fallbackText?: string
    heading?: string
  }>(),
  { modelValue: null, color: null, fallbackText: '', heading: '选择图标' }
)
const emit = defineEmits<{ close: []; 'update:modelValue': [value: string | null] }>()

const query = ref('')
const sectionId = ref(ICON_CATALOG_SECTIONS[0]?.id ?? '')
const searchRef = ref<HTMLInputElement | null>(null)

const selected = computed(() => {
  const value = props.modelValue
  return isIconName(value) && resolveIcon(value) ? value : ''
})
const previewIcon = computed(() => resolveIcon(selected.value))
const previewInitials = computed(() => initialsOfName(props.fallbackText))
const activeSection = computed(
  () =>
    ICON_CATALOG_SECTIONS.find((section) => section.id === sectionId.value) ??
    ICON_CATALOG_SECTIONS[0]
)
const searchResult = computed(() => searchIconCatalog(query.value))
const browsing = computed(() => !query.value.trim())

function pick(icon: CatalogIcon | string): void {
  const name = typeof icon === 'string' ? icon : icon.name
  if (!isIconName(name) || !resolveIcon(name)) return
  emit('update:modelValue', name)
}
function clearIcon(): void {
  emit('update:modelValue', null)
}
watch(
  () => props.open,
  async (open) => {
    if (!open) return
    query.value = ''
    if (!ICON_CATALOG_SECTIONS.some((section) => section.id === sectionId.value)) {
      sectionId.value = ICON_CATALOG_SECTIONS[0]?.id ?? ''
    }
    await nextTick()
    searchRef.value?.focus()
  }
)
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="ipd-backdrop ds-no-drag"
      @click.self="emit('close')"
      @keydown.esc.stop.prevent="emit('close')"
    >
      <div class="ipd-dialog" role="dialog" aria-modal="true" :aria-label="heading">
        <header class="ipd-head">
          <div class="ipd-preview" :style="projectIconStyle(color)" aria-live="polite">
            <UIcon v-if="previewIcon" :name="selected" :size="30" />
            <span v-else>{{ previewInitials }}</span>
          </div>
          <div class="ipd-head-main">
            <h2>{{ heading }}</h2>
            <p>{{ selected || '尚未选择图标，将使用项目名称首字' }}</p>
            <span class="ipd-tip">点选后立即更新当前预览；保存项目后生效</span>
          </div>
          <button
            type="button"
            class="ipd-close"
            title="完成并关闭"
            aria-label="完成并关闭"
            @click="emit('close')"
          >
            <UIcon name="i-heroicons-x-mark" :size="18" />
          </button>
        </header>

        <div class="ipd-tools">
          <label class="ipd-search">
            <UIcon name="i-heroicons-magnifying-glass" :size="16" />
            <input
              ref="searchRef"
              v-model="query"
              type="search"
              maxlength="80"
              placeholder="搜索图标名称或中文关键词，如：项目、rocket、folder…"
              aria-label="搜索图标"
            />
          </label>
          <button v-if="selected" type="button" class="ipd-btn" @click="clearIcon">
            使用首字（清除图标）
          </button>
        </div>

        <div v-if="browsing" class="ipd-tabs" role="tablist" aria-label="图标分类">
          <button
            v-for="section in ICON_CATALOG_SECTIONS"
            :key="section.id"
            type="button"
            role="tab"
            class="ipd-tab"
            :class="{ active: activeSection?.id === section.id }"
            :aria-selected="activeSection?.id === section.id"
            @click="sectionId = section.id"
          >
            {{ section.label }}
          </button>
        </div>

        <div class="ipd-scroll">
          <div v-if="browsing" class="ipd-grid">
            <button
              v-for="icon in activeSection?.icons ?? []"
              :key="icon.name"
              type="button"
              class="ipd-cell"
              :class="{ active: selected === icon.name }"
              :title="
                icon.keywords.length ? `${icon.name} · ${icon.keywords.join(' / ')}` : icon.name
              "
              :aria-label="`选择图标 ${icon.name}`"
              :aria-pressed="selected === icon.name"
              @click="pick(icon)"
            >
              <UIcon :name="icon.name" :size="23" />
            </button>
          </div>
          <template v-else>
            <div v-if="searchResult.items.length" class="ipd-grid">
              <button
                v-for="icon in searchResult.items"
                :key="icon.name"
                type="button"
                class="ipd-cell"
                :class="{ active: selected === icon.name }"
                :title="icon.name"
                :aria-label="`选择图标 ${icon.name}`"
                :aria-pressed="selected === icon.name"
                @click="pick(icon)"
              >
                <UIcon :name="icon.name" :size="23" />
              </button>
            </div>
            <div v-else class="ipd-empty">没有找到匹配的图标，试试更短的关键词。</div>
            <div v-if="searchResult.total" class="ipd-more">
              <span>共 {{ searchResult.total }} 个匹配图标</span>
            </div>
          </template>
        </div>

        <footer class="ipd-foot">
          <span>图标来自本地精选图标目录，覆盖 Heroicons、Lucide 与 Tabler，无需联网。</span>
          <button type="button" class="ipd-btn primary" @click="emit('close')">完成</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ipd-backdrop {
  position: fixed;
  inset: 0;
  z-index: 75;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
  background: rgba(8, 12, 20, 0.52);
  backdrop-filter: blur(3px);
}
.ipd-dialog {
  display: flex;
  flex-direction: column;
  width: min(780px, 100%);
  max-height: min(690px, 90vh);
  overflow: hidden;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 17px;
  background: var(--ds-panel, var(--bg-card));
  color: var(--ds-text, var(--text-primary));
  box-shadow: 0 24px 72px rgba(0, 0, 0, 0.35);
  font-family: var(--ds-sans, inherit);
}
.ipd-dialog * {
  box-sizing: border-box;
}
.ipd-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--ds-line-soft, var(--border));
}
.ipd-preview {
  display: grid;
  width: 58px;
  height: 58px;
  flex: none;
  place-items: center;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 16px;
  font-size: 18px;
  font-weight: 750;
  transition:
    color 0.15s,
    background-color 0.15s;
}
.ipd-head-main {
  min-width: 0;
  flex: 1;
}
.ipd-head-main h2 {
  font-size: 15px;
  font-weight: 680;
}
.ipd-head-main p {
  margin-top: 3px;
  overflow: hidden;
  color: var(--ds-accent, #6366f1);
  font: 11.5px var(--ds-mono, monospace);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ipd-tip {
  display: block;
  margin-top: 2px;
  color: var(--ds-text-3, var(--text-muted));
  font-size: 11px;
}
.ipd-close {
  display: grid;
  width: 34px;
  height: 34px;
  flex: none;
  place-items: center;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ds-text-2, var(--text-secondary));
  cursor: pointer;
}
.ipd-close:hover {
  background: var(--ds-panel-2, var(--bg-card-hover));
  color: var(--ds-text, var(--text-primary));
}
.ipd-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 18px 8px;
}
.ipd-search {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 7px;
  height: 35px;
  padding: 0 10px;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 9px;
  background: var(--ds-panel-2, var(--bg-elevated));
  color: var(--ds-text-3, var(--text-muted));
}
.ipd-search:focus-within {
  border-color: var(--ds-accent, #6366f1);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ds-accent, #6366f1) 15%, transparent);
}
.ipd-search input {
  min-width: 0;
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ds-text, var(--text-primary));
  font: inherit;
  font-size: 12px;
}
.ipd-btn {
  height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ds-line, var(--border));
  border-radius: 8px;
  background: var(--ds-panel, var(--bg-card));
  color: var(--ds-text-2, var(--text-secondary));
  font: inherit;
  font-size: 11.5px;
  font-weight: 550;
  white-space: nowrap;
  cursor: pointer;
}
.ipd-btn:hover {
  border-color: var(--ds-accent, #6366f1);
  color: var(--ds-text, var(--text-primary));
}
.ipd-btn.primary {
  border-color: var(--ds-accent, #6366f1);
  background: var(--ds-accent, #6366f1);
  color: var(--ds-accent-fg, #fff);
}
.ipd-tabs {
  display: flex;
  gap: 4px;
  padding: 2px 18px 9px;
  overflow-x: auto;
}
.ipd-tab {
  height: 27px;
  padding: 0 9px;
  flex: none;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--ds-text-2, var(--text-secondary));
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}
.ipd-tab:hover {
  background: var(--ds-panel-2, var(--bg-card-hover));
  color: var(--ds-text, var(--text-primary));
}
.ipd-tab.active {
  border-color: color-mix(in srgb, var(--ds-accent, #6366f1) 26%, transparent);
  background: color-mix(in srgb, var(--ds-accent, #6366f1) 11%, transparent);
  color: var(--ds-accent, #6366f1);
  font-weight: 650;
}
.ipd-scroll {
  min-height: 190px;
  flex: 1;
  overflow-y: auto;
  padding: 4px 18px 14px;
  scrollbar-width: thin;
}
.ipd-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(48px, 1fr));
  gap: 7px;
}
.ipd-cell {
  display: grid;
  aspect-ratio: 1;
  min-height: 46px;
  place-items: center;
  border: 1px solid var(--ds-line-soft, var(--border));
  border-radius: 11px;
  background: var(--ds-panel-2, var(--bg-elevated));
  color: var(--ds-text-2, var(--text-secondary));
  cursor: pointer;
  transition:
    border-color 0.12s,
    color 0.12s,
    background 0.12s,
    transform 0.12s;
}
.ipd-cell:hover {
  border-color: var(--ds-accent, #6366f1);
  background: var(--ds-panel, var(--bg-card));
  color: var(--ds-accent, #6366f1);
  transform: translateY(-1px);
}
.ipd-cell.active {
  border-color: var(--ds-accent, #6366f1);
  background: color-mix(in srgb, var(--ds-accent, #6366f1) 14%, transparent);
  color: var(--ds-accent, #6366f1);
  box-shadow: 0 0 0 1px var(--ds-accent, #6366f1);
}
.ipd-cell:focus-visible,
.ipd-btn:focus-visible,
.ipd-tab:focus-visible,
.ipd-close:focus-visible,
.ipd-more .ipd-btn:focus-visible {
  outline: 2px solid var(--ds-accent, #6366f1);
  outline-offset: 1px;
}
.ipd-empty {
  padding: 48px 12px;
  text-align: center;
  color: var(--ds-text-3, var(--text-muted));
  font-size: 12px;
}
.ipd-more {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding-top: 12px;
  color: var(--ds-text-3, var(--text-muted));
  font-size: 11px;
}
.ipd-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 18px;
  border-top: 1px solid var(--ds-line-soft, var(--border));
  color: var(--ds-text-3, var(--text-muted));
  font-size: 11px;
}
@media (max-width: 620px) {
  .ipd-dialog {
    max-height: 94vh;
  }
  .ipd-head {
    padding: 12px;
    gap: 10px;
  }
  .ipd-preview {
    width: 48px;
    height: 48px;
    border-radius: 13px;
  }
  .ipd-tools,
  .ipd-tabs,
  .ipd-scroll {
    padding-left: 12px;
    padding-right: 12px;
  }
  .ipd-tools {
    flex-wrap: wrap;
  }
  .ipd-foot {
    padding: 10px 12px;
  }
  .ipd-foot > span {
    display: none;
  }
}
</style>
