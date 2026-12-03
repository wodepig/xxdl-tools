<script setup lang="ts">
import type { FenxiWorkspace } from '../../../composables/fenxi/useFenxiWorkspace'

defineProps<{ ctx: FenxiWorkspace }>()
</script>

<template>
  <section class="space-y-4">
    <div class="fx-card">
      <h3 class="fx-title">mysql2 驱动</h3>
      <p class="fx-desc">
        驱动没有打进安装包，首次使用需要获取一次：可以联网自动下载（支持换成内网镜像），也可以指向一个已经放好
        mysql2 的目录。
      </p>

      <div class="mt-3 flex items-center gap-2 text-[13px]">
        <span
          class="fx-badge"
          :style="{
            backgroundColor: ctx.driver.value.ready ? '#10b98118' : '#f59e0b18',
            color: ctx.driver.value.ready ? '#10b981' : '#f59e0b'
          }"
        >
          {{ ctx.driver.value.ready ? '已就绪' : '未就绪' }}
        </span>
        <span :style="{ color: 'var(--text-secondary)' }">
          {{ ctx.driver.value.ready ? `mysql2 ${ctx.driver.value.version}` : ctx.driver.value.message }}
        </span>
      </div>
      <div v-if="ctx.driver.value.path" class="mt-1 break-all text-[11px]" :style="{ color: 'var(--text-muted)' }">
        {{ ctx.driver.value.path }}
      </div>

      <div class="mt-4 grid grid-cols-3 gap-2">
        <div>
          <label class="fx-label">registry</label>
          <input v-model="ctx.driverForm.value.registry" class="fx-input" placeholder="默认国内镜像" />
        </div>
        <div>
          <label class="fx-label">版本</label>
          <input v-model="ctx.driverForm.value.version" class="fx-input" placeholder="latest" />
        </div>
        <div>
          <label class="fx-label">存放目录</label>
          <div class="flex gap-1">
            <input v-model="ctx.driverForm.value.dir" class="fx-input" placeholder="默认工作目录下" />
            <button class="fx-btn" title="选择目录" @click="ctx.pickDriverDir">
              <UIcon name="i-heroicons-folder-open" size="15" />
            </button>
          </div>
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button class="fx-btn fx-btn-primary" :disabled="ctx.downloading.value" @click="ctx.downloadDriver">
          {{ ctx.downloading.value ? '下载中…' : '下载驱动' }}
        </button>
        <button class="fx-btn" :disabled="ctx.downloading.value" @click="ctx.setDriverDir">指定为驱动目录</button>
      </div>

      <div v-if="ctx.progress.value" class="mt-3">
        <div class="flex items-center justify-between text-[12px]">
          <span :style="{ color: 'var(--text-secondary)' }">{{ ctx.progress.value.message }}</span>
          <span :style="{ color: 'var(--text-muted)' }">{{ ctx.progress.value.done }}/{{ ctx.progress.value.total }}</span>
        </div>
        <div class="fx-progress">
          <div
            class="fx-progress-bar"
            :class="{ 'is-error': ctx.progress.value.phase === 'error' }"
            :style="{ width: `${ctx.progress.value.total ? Math.round((ctx.progress.value.done / ctx.progress.value.total) * 100) : 0}%` }"
          ></div>
        </div>
      </div>
    </div>

    <div class="fx-card">
      <h3 class="fx-title">数据库连接（.env）</h3>
      <p class="fx-desc">
        保存在 <code class="fx-code">{{ ctx.env.value?.path }}</code
        >，只覆盖 DB_* 五项，其它内容原样保留。
      </p>

      <div class="mt-3 grid grid-cols-2 gap-2">
        <div>
          <label class="fx-label">DB_HOST</label>
          <input v-model="ctx.envForm.value.host" class="fx-input" placeholder="127.0.0.1" />
        </div>
        <div>
          <label class="fx-label">DB_PORT</label>
          <input v-model="ctx.envForm.value.port" class="fx-input" placeholder="3306" />
        </div>
        <div>
          <label class="fx-label">DB_USER</label>
          <input v-model="ctx.envForm.value.user" class="fx-input" placeholder="root" />
        </div>
        <div>
          <label class="fx-label">DB_NAME</label>
          <input v-model="ctx.envForm.value.database" class="fx-input" placeholder="xxdl_finance" />
        </div>
        <div class="col-span-2">
          <label class="fx-label">DB_PASSWORD</label>
          <div class="flex gap-1">
            <input
              v-model="ctx.envForm.value.password"
              :type="ctx.showPassword.value ? 'text' : 'password'"
              class="fx-input"
              placeholder="数据库密码"
            />
            <button class="fx-btn" :title="ctx.showPassword.value ? '隐藏' : '显示'" @click="ctx.showPassword.value = !ctx.showPassword.value">
              <UIcon :name="ctx.showPassword.value ? 'i-heroicons-eye-slash' : 'i-heroicons-eye'" size="15" />
            </button>
          </div>
        </div>
      </div>

      <div class="mt-3 flex flex-wrap items-center gap-2">
        <button class="fx-btn fx-btn-primary" :disabled="ctx.busy.value" @click="ctx.saveEnv">保存 .env</button>
        <button class="fx-btn" :disabled="ctx.testing.value || !ctx.driver.value.ready" @click="ctx.testConnection">
          {{ ctx.testing.value ? '测试中…' : '测试连接' }}
        </button>
        <span v-if="!ctx.driver.value.ready" class="text-[11px]" :style="{ color: '#f59e0b' }">
          驱动未就绪时无法测试连接
        </span>
      </div>

      <div
        v-if="ctx.connResult.value"
        class="mt-3 rounded-lg border p-3 text-[12px]"
        :style="{
          borderColor: ctx.connResult.value.ok ? '#10b981' : '#ef4444',
          backgroundColor: ctx.connResult.value.ok ? '#10b98110' : '#ef444410'
        }"
      >
        <div :style="{ color: 'var(--text-primary)' }">目标：{{ ctx.connResult.value.target }}</div>
        <div v-if="ctx.connResult.value.serverVersion" :style="{ color: 'var(--text-secondary)' }">
          版本：{{ ctx.connResult.value.serverVersion }}
        </div>
        <div :style="{ color: 'var(--text-secondary)' }">
          业务表：{{ ctx.connResult.value.tableOk ? '可访问' : '不可访问' }}
        </div>
        <div :style="{ color: ctx.connResult.value.ok ? '#10b981' : '#ef4444' }">{{ ctx.connResult.value.message }}</div>
      </div>
    </div>
  </section>
</template>
