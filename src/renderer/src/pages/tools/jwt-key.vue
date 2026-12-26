<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  JWT_ALGORITHMS,
  type JwtAlgorithm,
  type JwtGenerateResult,
  type JwtRsaModulus,
  type JwtSignResult,
  type JwtVerifyResult
} from '../../../../shared/types/jwt-key'
import { ipcClient } from '../../ipc/client'
import { useQuickClipboard } from '../../composables/useQuickClipboard'

const { copiedKey, notice, copyText, pasteText, flash } = useQuickClipboard()
const tab = ref<'generate' | 'sign' | 'verify'>('generate')

// ——— 密钥生成 ———
const genAlgorithm = ref<JwtAlgorithm>('HS256')
const modulusBits = ref<JwtRsaModulus>(2048)
const generating = ref(false)
const genResult = ref<JwtGenerateResult | null>(null)
const generated = computed(() => (genResult.value?.ok ? genResult.value : null))
const isHmac = computed(() => genAlgorithm.value.startsWith('HS'))
const isRsa = computed(() => genAlgorithm.value.startsWith('RS') || genAlgorithm.value.startsWith('PS'))

async function generate(): Promise<void> {
  if (generating.value) return
  generating.value = true
  genResult.value = null
  try {
    genResult.value = await ipcClient.jwtKey.generate({
      algorithm: genAlgorithm.value,
      modulusBits: isRsa.value ? modulusBits.value : undefined
    })
    if (genResult.value.ok) flash('新密钥已在本地生成')
  } catch (error) {
    genResult.value = { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    generating.value = false
  }
}
function clearGenerated(): void {
  genResult.value = null
}
function useGeneratedForSign(): void {
  const result = generated.value
  if (!result) return
  signAlgorithm.value = result.algorithm
  signKey.value = result.kind === 'hmac' ? result.secret : result.privateKey
  tab.value = 'sign'
}

// ——— 签发 ———
const signAlgorithm = ref<JwtAlgorithm>('HS256')
const signKey = ref('')
const signPayload = ref('{\n  "sub": "local-user",\n  "name": "本地用户"\n}')
const signing = ref(false)
const signResult = ref<JwtSignResult | null>(null)
async function sign(): Promise<void> {
  if (signing.value) return
  signing.value = true
  signResult.value = null
  try {
    signResult.value = await ipcClient.jwtKey.sign({
      algorithm: signAlgorithm.value,
      key: signKey.value,
      payload: signPayload.value
    })
  } catch (error) {
    signResult.value = { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    signing.value = false
  }
}
async function pasteSignKey(): Promise<void> {
  const text = await pasteText()
  if (text !== null) signKey.value = text.trim()
}
async function pastePayload(): Promise<void> {
  const text = await pasteText()
  if (text !== null) signPayload.value = text
}
function sendToVerify(): void {
  if (!signResult.value?.ok) return
  verifyToken.value = signResult.value.token
  verifyKey.value =
    generated.value && generated.value.kind !== 'hmac' && generated.value.algorithm === signAlgorithm.value
      ? generated.value.publicKey
      : generated.value?.kind === 'hmac' && generated.value.algorithm === signAlgorithm.value
        ? generated.value.secret
        : signKey.value
  verifyResult.value = null
  tab.value = 'verify'
}

// ——— 验证 ———
const verifyToken = ref('')
const verifyKey = ref('')
const verifying = ref(false)
const verifyResult = ref<JwtVerifyResult | null>(null)
async function verify(): Promise<void> {
  if (verifying.value) return
  verifying.value = true
  verifyResult.value = null
  try {
    verifyResult.value = await ipcClient.jwtKey.verify({ token: verifyToken.value, key: verifyKey.value })
  } catch (error) {
    verifyResult.value = { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    verifying.value = false
  }
}
async function pasteVerify(field: 'token' | 'key'): Promise<void> {
  const text = await pasteText()
  if (text === null) return
  if (field === 'token') verifyToken.value = text.trim()
  else verifyKey.value = text.trim()
}
const verifiedHeader = computed(() => {
  const result = verifyResult.value
  return result?.ok && result.header ? JSON.stringify(result.header, null, 2) : ''
})
const verifiedPayload = computed(() => {
  const result = verifyResult.value
  return result?.ok && result.payload !== undefined ? JSON.stringify(result.payload, null, 2) : ''
})
</script>

<template>
  <div class="tool-page tt-page tool-jwt-key" style="--tt-accent:#f59e0b">
    <div class="tt-hero">
      <div>
        <h1>JWT 密钥工具</h1>
        <p>在本机生成 HMAC 共享密钥或 RSA/EC 密钥对，并直接用它们签发、验证 JWT。密钥只存在当前页面内存，不写数据库、不写日志、不会上传。</p>
      </div>
      <div class="tt-seg" role="tablist" aria-label="JWT 工作模式">
        <button :class="{ active: tab === 'generate' }" role="tab" :aria-selected="tab === 'generate'" @click="tab = 'generate'">生成密钥</button>
        <button :class="{ active: tab === 'sign' }" role="tab" :aria-selected="tab === 'sign'" @click="tab = 'sign'">签发 JWT</button>
        <button :class="{ active: tab === 'verify' }" role="tab" :aria-selected="tab === 'verify'" @click="tab = 'verify'">验证 JWT</button>
      </div>
    </div>

    <section v-if="tab === 'generate'" class="tt-card">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />本地生成密钥</h2>
        <span class="tt-pill">CSPRNG</span>
      </div>
      <div class="tt-card-body">
        <div class="tt-inline">
          <label class="tt-label" style="margin:0">算法</label>
          <select v-model="genAlgorithm" class="tt-select" aria-label="密钥算法">
            <option v-for="algorithm in JWT_ALGORITHMS" :key="algorithm" :value="algorithm">{{ algorithm }}</option>
          </select>
          <template v-if="isRsa">
            <label class="tt-label" style="margin:0">RSA 位数</label>
            <select v-model.number="modulusBits" class="tt-select" aria-label="RSA 密钥长度">
              <option :value="2048">2048</option>
              <option :value="3072">3072</option>
              <option :value="4096">4096</option>
            </select>
          </template>
          <button class="tt-btn primary" :disabled="generating" @click="generate">{{ generating ? '生成中…' : '生成密钥' }}</button>
          <button v-if="genResult" class="tt-btn" @click="clearGenerated">清除</button>
        </div>
        <div class="tt-hint">
          {{ isHmac ? '生成高熵 Base64URL 字符串作为共享密钥；签发和验证时使用该字符串的 UTF-8 字节。' : isRsa ? '生成 PKCS#8 私钥和 SPKI 公钥；RS 使用 PKCS#1 v1.5，PS 使用 PSS。' : '生成对应曲线的 PKCS#8 私钥和 SPKI 公钥；ES 签名使用 JOSE 的固定长度 r||s。' }}
        </div>
        <div v-if="genResult && !genResult.ok" class="tt-error">{{ genResult.error }}</div>
        <template v-if="generated">
          <div v-if="generated.kind === 'hmac'" class="tt-field">
            <div class="tt-label">
              <span>共享密钥 · {{ generated.algorithm }}</span>
              <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'gen-secret' }" @click="copyText(generated.secret, 'gen-secret', '共享密钥')">{{ copiedKey === 'gen-secret' ? '已复制' : '复制密钥' }}</button>
            </div>
            <textarea :value="generated.secret" readonly class="tt-textarea tt-key-output" spellcheck="false" />
          </div>
          <div v-else class="tt-grid">
            <div class="tt-field">
              <div class="tt-label">
                <span>私钥 · PKCS#8（保密）</span>
                <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'gen-private' }" @click="copyText(generated.privateKey, 'gen-private', '私钥')">{{ copiedKey === 'gen-private' ? '已复制' : '复制私钥' }}</button>
              </div>
              <textarea :value="generated.privateKey" readonly class="tt-textarea tt-key-output" spellcheck="false" />
            </div>
            <div class="tt-field">
              <div class="tt-label">
                <span>公钥 · SPKI（可分发）</span>
                <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'gen-public' }" @click="copyText(generated.publicKey, 'gen-public', '公钥')">{{ copiedKey === 'gen-public' ? '已复制' : '复制公钥' }}</button>
              </div>
              <textarea :value="generated.publicKey" readonly class="tt-textarea tt-key-output" spellcheck="false" />
            </div>
          </div>
          <div class="tt-actions"><button class="tt-btn primary" @click="useGeneratedForSign">使用此密钥签发 →</button></div>
        </template>
        <div class="tt-hint">私钥和共享密钥复制后会进入系统剪贴板，请只在可信环境使用。页面不提供保存位置，切换工具标签会保留到标签关闭。</div>
      </div>
    </section>

    <section v-if="tab === 'sign'" class="tt-card">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />签发 JWT</h2>
        <span class="tt-hint">自动生成 Header · 不自动添加时间/受众声明</span>
      </div>
      <div class="tt-card-body">
        <div class="tt-inline">
          <label class="tt-label" style="margin:0">签名算法</label>
          <select v-model="signAlgorithm" class="tt-select" aria-label="签发算法">
            <option v-for="algorithm in JWT_ALGORITHMS" :key="algorithm" :value="algorithm">{{ algorithm }}</option>
          </select>
          <span class="tt-hint">密钥必须与算法类型匹配：HS 用共享密钥，RS/PS 用 RSA 私钥，ES 用 EC 私钥。</span>
        </div>
        <div class="tt-grid">
          <div class="tt-field">
            <div class="tt-label">
              <span>签名密钥（粘贴）</span>
              <span class="tt-actions"><button class="tt-btn sm" @click="pasteSignKey">粘贴密钥</button><button class="tt-btn sm" :disabled="!signKey" @click="signKey = ''">清除</button></span>
            </div>
            <textarea v-model="signKey" class="tt-textarea tall" spellcheck="false" placeholder="粘贴共享密钥或 PKCS#8 私钥 PEM…" />
          </div>
          <div class="tt-field">
            <div class="tt-label">
              <span>Payload · JSON 对象</span>
              <span class="tt-actions"><button class="tt-btn sm" @click="pastePayload">粘贴 Payload</button></span>
            </div>
            <textarea v-model="signPayload" class="tt-textarea tall" spellcheck="false" placeholder='{"sub":"user-1","name":"测试"}' />
          </div>
        </div>
        <div class="tt-actions">
          <button class="tt-btn primary" :disabled="signing" @click="sign">{{ signing ? '签发中…' : '签发并生成 JWT' }}</button>
        </div>
        <div v-if="signResult && !signResult.ok" class="tt-error">{{ signResult.error }}</div>
        <div v-if="signResult?.ok" class="tt-field">
          <div class="tt-label">
            <span>紧凑 JWT</span>
            <span class="tt-actions">
              <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'signed-token' }" @click="copyText(signResult.token, 'signed-token', 'JWT')">{{ copiedKey === 'signed-token' ? '已复制' : '复制 JWT' }}</button>
              <button class="tt-btn sm" @click="sendToVerify">填入验证区 →</button>
            </span>
          </div>
          <textarea :value="signResult.token" readonly class="tt-textarea" spellcheck="false" />
        </div>
        <div class="tt-hint">Header 固定为 <code>{ alg, typ: "JWT" }</code>。Payload 原样参与签名；过期、受众、签发者等业务声明由调用方自行填写，本工具不会修改。</div>
      </div>
    </section>

    <section v-if="tab === 'verify'" class="tt-card">
      <div class="tt-card-head">
        <h2><span class="tt-dot" />验证 JWT</h2>
        <span class="tt-hint">只验证签名，不将 Payload 声明当作已校验的业务授权</span>
      </div>
      <div class="tt-card-body">
        <div class="tt-field">
          <div class="tt-label">
            <span>紧凑 JWT（粘贴或输入）</span>
            <span class="tt-actions"><button class="tt-btn sm" @click="pasteVerify('token')">粘贴 Token</button><button class="tt-btn sm" :disabled="!verifyToken" @click="verifyToken = ''">清除</button></span>
          </div>
          <textarea v-model="verifyToken" class="tt-textarea short" spellcheck="false" placeholder="eyJhbGci…" />
        </div>
        <div class="tt-field">
          <div class="tt-label">
            <span>验证密钥（共享密钥、公钥 PEM；也可粘贴对应私钥）</span>
            <span class="tt-actions"><button class="tt-btn sm" @click="pasteVerify('key')">粘贴密钥</button><button class="tt-btn sm" :disabled="!verifyKey" @click="verifyKey = ''">清除</button></span>
          </div>
          <textarea v-model="verifyKey" class="tt-textarea short" spellcheck="false" placeholder="粘贴共享密钥或 SPKI 公钥 PEM…" />
        </div>
        <div class="tt-actions"><button class="tt-btn primary" :disabled="verifying" @click="verify">{{ verifying ? '验证中…' : '验证签名' }}</button></div>
        <template v-if="verifyResult?.ok">
          <div v-if="verifyResult.valid" class="tt-ok">✓ 签名有效 · {{ verifyResult.algorithm }} · Header 和 Payload 由已验证的 Token 解码</div>
          <div v-else class="tt-error">✕ {{ verifyResult.error }}</div>
          <div v-if="verifiedHeader" class="tt-grid">
            <div class="tt-field">
              <div class="tt-label">
                <span>Header（解码）</span>
                <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'verified-header' }" @click="copyText(verifiedHeader, 'verified-header', 'Header')">{{ copiedKey === 'verified-header' ? '已复制' : '复制' }}</button>
              </div>
              <div class="tt-output">{{ verifiedHeader }}</div>
            </div>
            <div class="tt-field">
              <div class="tt-label">
                <span>Payload（{{ verifyResult.valid ? '已验证签名' : '未通过验证，仅供查看' }}）</span>
                <button class="tt-btn sm" :class="{ 'is-copied': copiedKey === 'verified-payload' }" @click="copyText(verifiedPayload, 'verified-payload', 'Payload')">{{ copiedKey === 'verified-payload' ? '已复制' : '复制' }}</button>
              </div>
              <div class="tt-output">{{ verifiedPayload }}</div>
            </div>
          </div>
          <div class="tt-hint">签名有效只证明持有对应密钥的一方签发了这段内容；不会自动校验 exp、nbf、iss、aud，也不会请求 Token 中声明的任何 URL。</div>
        </template>
        <div v-if="verifyResult && !verifyResult.ok" class="tt-error">{{ verifyResult.error }}</div>
      </div>
    </section>

    <Teleport to="body"><div v-if="notice" class="tt-notice">{{ notice }}</div></Teleport>
  </div>
</template>
