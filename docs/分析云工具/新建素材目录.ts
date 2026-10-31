#!/usr/bin/env node
/**
 * 新建素材目录
 *
 * 功能：
 *   1) 读取清单文件（默认脚本同目录的 清单.json，也可以用第一个参数指定别的文件），格式：
 *        [
 *          { "832743242260234240": "汇总年度销售额" },
 *          { "832835550355865600": "月度销售同比分析可视化" }
 *        ]
 *      每个元素是一个对象，key = 指标 id，value = 中文名。
 *   2) 按 value 中文名在脚本同目录下建一级子目录；
 *   3) 目录里写一份 req.json，内容为单元素数组，格式与清单一致：
 *        [{ "<id>": "<中文名>" }]
 *      （紧凑写法、UTF-8 无 BOM、末尾一个换行）
 *
 * 约定：
 *   - 目录已存在且已有 req.json 时默认跳过，不覆盖；加 --force 才会覆盖。
 *   - 名字里带 / \ : * ? " < > | 的一律拒绝（Windows 非法字符），带 . 的也会拒绝，
 *     因为 seentao-materials.ts 会把目录名按「.」切段取 task_name。
 *   - value 必须与目录名一致，取值时用 Object.values(obj)[0] 拿中文名。
 *
 * 用法：
 *   node 新建素材目录.ts            -> 读 清单.json
 *   node 新建素材目录.ts 某清单.json -> 读指定清单
 *   node 新建素材目录.ts --force    -> 已存在的 req.json 也覆盖
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ───────────────────────── 配置区 ─────────────────────────

/** 素材文件名（与 seentao-materials.ts 的约定一致） */
const REQ_FILE = 'req.json';

/** 默认清单文件名 */
const DEFAULT_LIST = '清单.json';

/** 这些目录永远不碰 */
const SKIP_DIRS = new Set(['node_modules', 'result', '.git', '.idea', '.vscode']);

/** 目录名非法字符（Windows 文件名禁用 + 会干扰 seentao-materials.ts 分段规则的 .） */
const ILLEGAL_CHARS = /[/\\:*?"<>|.]|^\s+|\s+$/;

// ───────────────────────── 基础设施 ─────────────────────────

/** 脚本自身所在目录（以脚本位置为准，不受运行时 cwd 影响） */
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code: string, text: string): string =>
    USE_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text;
const log = {
    section: (t: string) => console.log(`\n${paint('1;36', `>>> ${t}`)}`),
    ok: (t: string) => console.log(`${paint('32', '[ OK ]')} ${t}`),
    skip: (t: string) => console.log(`${paint('33', '[SKIP]')} ${t}`),
    warn: (t: string) => console.log(`${paint('33', '[WARN]')} ${t}`),
    error: (t: string) => console.log(`${paint('31', '[ERROR]')} ${t}`),
};

// ───────────────────────── 参数解析 ─────────────────────────

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const fileArg = argv.find((a) => !a.startsWith('--'));
const listPath = fileArg ? resolve(fileArg) : join(SCRIPT_DIR, DEFAULT_LIST);

// ───────────────────────── 主流程 ─────────────────────────

function main(): void {
    log.section(`读取清单: ${listPath}`);
    if (!existsSync(listPath)) {
        log.error(`清单文件不存在: ${listPath}`);
        log.warn(`请把清单放到脚本同目录并命名为「${DEFAULT_LIST}」，或用参数指定: node 新建素材目录.ts 某清单.json`);
        process.exit(1);
    }

    let raw: unknown;
    try {
        raw = JSON.parse(readFileSync(listPath, 'utf-8'));
    } catch (e) {
        log.error(`清单不是合法 JSON: ${(e as Error).message}`);
        process.exit(1);
    }
    if (!Array.isArray(raw)) {
        log.error('清单顶层必须是数组，例如 [{ "id": "中文名" }, ...]');
        process.exit(1);
    }

    // 解析 + 去重
    const entries: { id: string; name: string }[] = [];
    const seenName = new Map<string, string>(); // name -> id
    let invalid = 0;
    let dup = 0;

    for (const [i, item] of raw.entries()) {
        const bad = (msg: string) => {
            log.error(`第 ${i + 1} 项不合法: ${msg} -> ${JSON.stringify(item)}`);
            invalid++;
        };
        if (typeof item !== 'object' || item === null || Array.isArray(item)) {
            bad('必须是对象');
            continue;
        }
        const keys = Object.keys(item as object);
        if (keys.length !== 1) {
            bad('对象里必须恰好有一个键');
            continue;
        }
        const id = keys[0];
        const name = (item as Record<string, unknown>)[id];
        if (typeof name !== 'string' || name.trim() === '') {
            bad('value（中文名）必须是非空字符串');
            continue;
        }
        const cleanName = name.trim();
        if (ILLEGAL_CHARS.test(cleanName)) {
            bad(`中文名包含非法字符（Windows 禁用字符或「.」）: ${cleanName}`);
            continue;
        }
        const prev = seenName.get(cleanName);
        if (prev) {
            if (prev === id) {
                log.warn(`重复条目，已去重: ${cleanName} (${id})`);
            } else {
                log.warn(`中文名重复但 id 不同，跳过后到的: ${cleanName} -> ${id}（已登记的是 ${prev}）`);
            }
            dup++;
            continue;
        }
        seenName.set(cleanName, id);
        entries.push({ id, name: cleanName });
    }

    if (entries.length === 0) {
        log.error('清单里没有可用条目，结束。');
        process.exit(1);
    }

    log.section(`开始创建目录（共 ${entries.length} 项${force ? '，--force 覆盖已存在' : ''}）`);
    let created = 0;
    let skipped = 0;

    for (const { id, name } of entries) {
        if (SKIP_DIRS.has(name)) {
            log.skip(`「${name}」是保留目录名，不创建`);
            skipped++;
            continue;
        }
        const dir = join(SCRIPT_DIR, name);
        const reqPath = join(dir, REQ_FILE);

        if (existsSync(reqPath) && !force) {
            log.skip(`已存在: ${name}/${REQ_FILE}（加 --force 可覆盖）`);
            skipped++;
            continue;
        }
        try {
            mkdirSync(dir, { recursive: true });
            writeFileSync(reqPath, JSON.stringify([{ [id]: name }], null, 0) + '\n', 'utf-8');
            log.ok(`${name}/${REQ_FILE}  <-  [{"${id}":"${name}"}]`);
            created++;
        } catch (e) {
            log.error(`创建失败: ${name} -> ${(e as Error).message}`);
        }
    }

    log.section('完成');
    console.log(`  新建 ${created} / 跳过 ${skipped} / 清单不合法 ${invalid} / 重复去重 ${dup}`);
    console.log(`  提示: 取中文名用 Object.values(obj)[0]，obj 来自 req.json 数组的元素。`);
    if (invalid > 0) process.exit(2);
}

main();
