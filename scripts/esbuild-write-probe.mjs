/**
 * esbuild 写入探针
 * ---------------------------------------------------------------
 * 用来定位 "Failed to write to output file: ... Access is denied" 的真正范围：
 *   - 只有 node_modules/.vite 被拒  -> 目录权限 / 缓存目录被特殊防护
 *   - 所有位置都被拒               -> esbuild.exe 子进程本身被安全软件降权/沙箱
 *   - 只有 .map 被拒               -> 按扩展名拦截（DLP / 杀软脚本监控）
 *
 * 用法：
 *   node scripts/esbuild-write-probe.mjs
 *   node scripts/esbuild-write-probe.mjs D:\\ws_project\\xxdl-tools
 */
import { build } from 'esbuild'
import { existsSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const projectRoot = resolve(process.argv[2] || process.cwd())

const targets = [
  join(projectRoot, 'node_modules', '.vite', '_esbuild_probe'),
  join(projectRoot, '_esbuild_probe'),
  join(process.env.LOCALAPPDATA || join(homedir(), '.cache'), 'xxdl-tools-vite-cache', '_esbuild_probe'),
  join(tmpdir(), '_esbuild_probe')
]

const cases = [
  { label: 'js only', sourcemap: false },
  { label: 'js + sourcemap', sourcemap: true }
]

console.log(`projectRoot = ${projectRoot}`)
console.log(`node        = ${process.version}`)
console.log('')

let anyFail = false

for (const dir of targets) {
  for (const c of cases) {
    try {
      await build({
        stdin: { contents: 'export const probe = 42', loader: 'js', resolveDir: projectRoot },
        bundle: true,
        format: 'esm',
        splitting: true,
        sourcemap: c.sourcemap,
        outdir: dir,
        write: true,
        logLevel: 'silent',
        absWorkingDir: projectRoot
      })
      console.log(`OK    ${c.label.padEnd(14)} -> ${dir}`)
    } catch (err) {
      anyFail = true
      const msg = String(err?.message || err).split('\n')[0]
      console.log(`FAIL  ${c.label.padEnd(14)} -> ${dir}`)
      console.log(`        ${msg}`)
    }
  }
  try {
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
  } catch (err) {
    console.log(`        (清理失败: ${String(err?.message || err).split('\n')[0]})`)
  }
}

console.log('')
if (!anyFail) {
  console.log('结论：esbuild 在所有测试位置都能写入 -> 问题不在 esbuild 写入权限')
  console.log('      接下来检查缓存目录是否被占用（多个 dev 进程）或退回 pnpm dev 复现')
} else {
  console.log('结论：存在写入失败点，按上面的分布判断：')
  console.log('      * 只有 node_modules 相关失败 -> node_modules ACL / 只读属性 / 同步盘')
  console.log('      * 所有位置都失败           -> 安全软件或 DLP 对 esbuild.exe 降权/拦截')
  console.log('      * 只有 sourcemap 失败      -> 按 .map 扩展名拦截（用 sourcemap:false 绕过）')
}
