/**
 * =============================================================================
 *  seentao_course_task 素材生成脚本
 * =============================================================================
 *
 *  功能概览
 *  ---------------------------------------------------------------------------
 *  1) 扫描「脚本所在目录」下的所有一级子目录，凡是包含 req.json 的目录就算一个素材目录，
 *     登记它的目录名（req.json 的上一级目录名）等信息，组成对象数组。
 *  2) 子目录名包含 . 时按 . 分割并取下标 index = 1 的那一段；不包含 . 时直接使用
 *     完整目录名作为查询参数，执行：
 *       SELECT id, task_id, task_name FROM xxdl_finance.seentao_course_task
 *       WHERE task_type IN ('11', '999') AND task_name = ?
 *     查询结果：
 *       - 恰好 1 条 -> 结果名 = 该行的 task_id
 *       - 0 条      -> 结果名 = 未找到
 *       - 多条      -> 在终端里列出候选行，手动输入序号挑一条；输入 0 或直接回车 = 未找到
 *                      同一个查询参数只问一次，重复参数的目录会沿用你的选择；
 *                      非交互环境（CI、管道输入、设置了 NO_PROMPT=1）无法询问，直接按未找到处理
 *  3) 在脚本目录下创建 result/ 目录，把每个素材目录里的 req.json 复制进去，并重命名为「结果名」
 *     （结果名重复时自动补 _2 / _3 ...，同时在日志里告警）。
 *  4) 对复制后的文件做全局文本替换（纯字面量替换，占位符本身的大括号原样保留）：
 *       数据集ID              -> {{datasetId}}
 *       数据集PUID            -> {{datasetPuid}}
 *       故事板id              -> {{storyboardId}}
 *       相对23年6月的年份数字  -> {{relativeMonthFrom2023June}}
 *       相对23年9月的年份数字  -> {{relativeMonthFrom2023Sep}}
 *  5) 把替换后的内容按 JSON 解析，找到任意层级的 storyUid 字段，把它的值改成 {{storyboardId}}；
 *     同时把 dataviewDsModel.bqcTable 里的 id / code 改成 {{datasetId}}、parentId 改成 {{datasetPuid}}，
 *     并删除 uid 与 dataviewObjs[].uid（避免把来源面板的 uid 带进素材）。
 *  6) 把处理结果写成对照表放在 result/ 里，文件名取自「脚本所在目录自身的名字」，
 *     例如脚本放在 .../2026-09批次/ 下，则输出 result/2026-09批次.json
 *     （如果脚本直接躺在盘符根目录这类取不到目录名的地方，回退成 result.json）。
 *     也可以改成用上一级目录名，见常量 RESULT_JSON_NAME_SOURCE。
 *     每条记录只保留对照时真正需要的字段：
 *       index / dirName / queryParam / resultName / status / outputFile / storyUid / message
 *     （storyUid 为被替换的处数；文本替换的逐项命中次数只在控制台打印，不写进对照表）
 *
 *  运行环境
 *  ---------------------------------------------------------------------------
 *  Node >= 22.18（原生支持直接执行 .ts，无需 ts-node / tsx），Node 25 可直接用。
 *
 *  配置（数据库连接信息）
 *  ---------------------------------------------------------------------------
 *  连接信息不写在代码里，放在「脚本同目录」的 .env：
 *      DB_HOST=127.0.0.1
 *      DB_PORT=3306
 *      DB_USER=root
 *      DB_PASSWORD=你的密码
 *      DB_NAME=xxdl_finance
 *  - 脚本用 Node 自带的 process.loadEnvFile 读取，不需要 dotenv，也不用加命令行参数
 *    （需要 Node ≥ 20.12 / 21.7；版本不够时会告警并退回默认值）。
 *  - 缺哪一项就用默认值兜底；真实环境变量优先级高于 .env，可临时覆盖而不改文件。
 *  - .env 里值为空的行会被忽略；密码含 # 或空格时请用双引号包起来。
 *
 *  依赖（mysql2）
 *  ---------------------------------------------------------------------------
 *  脚本按「本地优先、全局兜底」的顺序自己去找 mysql2，两种装法都能用：
 *      pnpm add mysql2        # 装到脚本目录（或它的任意上级目录，Node 会逐级往上找）
 *      pnpm add -g mysql2     # 装到全局，本地没有时脚本会自动回退到全局
 *  - 为什么全局要特殊处理：ESM 的 `import` 只认当前文件所在目录逐级往上的 node_modules，
 *    既不认 NODE_PATH，也完全不看全局安装的包。所以脚本用 createRequire 解析出全局包的真实
 *    路径（Windows 的 %APPDATA%\npm、pnpm 的 $PNPM_HOME\global\<ver>、yarn、/usr/local/lib…，
 *    最后还会问一下 pnpm/npm 的 root -g），再按绝对路径 import。
 *  - 想在全局之外再指个自定义位置，可以设 NODE_PATH=D:\some\node_modules。
 *  - 自检当前环境能不能用：node seentao-materials.ts --check-deps
 *  - 本脚本和 bat 都不会自动安装依赖，也不会生成 node_modules / package.json。
 *
 *  运行方式
 *  ---------------------------------------------------------------------------
 *  Windows 一键运行：把「一键运行.bat」和本文件放在同一个目录，双击即可
 *    - 自动切到脚本目录、检查 Node 版本、探测 mysql2 能否解析（只探测，不安装、不生成任何文件）
 *    - 跑完会暂停等按键，方便看日志；命中多条时可以在这里直接输入序号选择
 *  命令行运行：
 *    node seentao-materials.ts
 *    NO_PROMPT=1 node seentao-materials.ts     # 关闭交互选择（cmd 里先 set NO_PROMPT=1）
 *
 *  小提示
 *  ---------------------------------------------------------------------------
 *  - 如果运行时报 `Cannot use 'import.meta' outside a module`，说明脚本所在目录里有一个
 *    package.json 且它的 "type" 不是 "module"。两种解法任选：
 *      a. 把 package.json 里的 "type" 改成 "module"；
 *      b. 把脚本后缀改成 .mts 再运行：node seentao-materials.mts
 *  - 目录名里没有 . 时直接按完整目录名查询；存在 . 但取不到指定段时，才按「未找到」处理并打警告。
 * =============================================================================
 */

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ─────────────────────────────────────────────────────────────────────────────
//  一、配置区（按需修改）
// ─────────────────────────────────────────────────────────────────────────────

/** MySQL 连接配置不写在这里 —— 放在脚本同目录的 .env（见「三、环境变量」）。 */

/** 固定查询条件：同时支持普通任务（11）和扩展任务（999）。 */
const TASK_TYPES = ['11', '999'] as const;

/** 业务表（带库名前缀，与需求给的 SQL 保持一致） */
const TABLE = 'xxdl_finance.seentao_course_task';

/** 结果名取自哪一列（可选 'task_id' | 'id'） */
const RESULT_NAME_COLUMN: 'task_id' | 'id' = 'task_id';

/** 查询语句：前两个占位符是支持的任务类型，最后一个是目录名解析出的任务名称。 */
const SQL = `SELECT id, task_id, task_name FROM ${TABLE} WHERE task_type IN (?, ?) AND task_name = ?`;

// —— 目录 / 文件约定 ——

/** 素材文件名 */
const REQ_FILE = 'req.json';
/** 输出目录名 */
const RESULT_DIR = 'result';
/** 对照表文件名的兜底值：正常情况下用「脚本所在目录自身的名字」命名，取不到时才用它 */
const RESULT_JSON_FALLBACK = 'result.json';
/**
 * 对照表命名来源：
 *   'self'   = 脚本所在目录自身的名字（默认）
 *   'parent' = 脚本目录的上一级目录名
 */
const RESULT_JSON_NAME_SOURCE: 'parent' | 'self' = 'self';
/** 目录名分割符 */
const DIR_SEPARATOR = '.';
/** 取分割后的第几段作为查询参数（0 起算，1 即第 2 段） */
const DIR_PARAM_INDEX = 1;
/** 查不到唯一结果时（命中 0 条，或命中多条但没采用任何一条）的占位结果名 */
const NOT_FOUND = '未找到';
/** 命中多条时是否在终端里手动选择；设环境变量 NO_PROMPT=1 可强制关闭 */
const ALLOW_INTERACTIVE_PICK = process.env.NO_PROMPT !== '1';
/** 扫描一级子目录时直接跳过的目录名，避免把依赖目录 / 输出目录当成素材目录 */
const SKIP_DIRS = new Set(['node_modules', RESULT_DIR, '.git', '.idea', '.vscode']);

// —— 全局文本替换表（纯字面量替换，区分大小写）——

interface TextReplacement {
  /** 原文，直接按字面量匹配 */
  from: string;
  /** 替换后的字符串，大括号原样写入文件 */
  to: string;
}

const TEXT_REPLACEMENTS: TextReplacement[] = [
  { from: '数据集ID', to: '{{datasetId}}' },
  { from: '数据集PUID', to: '{{datasetPuid}}' },
  { from: '故事板id', to: '{{storyboardId}}' },
  { from: '相对23年6月的年份数字', to: '{{relativeMonthFrom2023June}}' },
  { from: '相对23年9月的年份数字', to: '{{relativeMonthFrom2023Sep}}' },
];

// —— JSON 结构层面的替换 ——

/** 需要被替换值的字段名（任意层级都会找） */
const STORY_UID_KEY = 'storyUid';
/** 该字段替换后的值 */
const STORY_UID_VALUE = '{{storyboardId}}';

/** bqcTable（BQC 表引用）在 req.json 中的固定路径（根级，无 data 包裹层） */
const BQC_TABLE_PATH = ['dataviewDsModel', 'bqcTable'] as const;
/** bqcTable.id / bqcTable.code 替换后的值：数据集ID */
const BQC_TABLE_DATASET_ID_VALUE = '{{datasetId}}';
/** bqcTable.parentId 替换后的值：数据集PUID */
const BQC_TABLE_DATASET_PUID_VALUE = '{{datasetPuid}}';
/** bqcTable 中改成数据集ID占位符的字段 */
const BQC_TABLE_DATASET_ID_KEYS = ['id', 'code'] as const;
/** bqcTable 中改成数据集PUID占位符的字段 */
const BQC_TABLE_PARENT_ID_KEY = 'parentId';

/** 需要删除 uid 字段的位置：根级 uid 与 dataviewObjs[].uid */
const UID_KEY = 'uid';
/** 根级的子面板数组字段名 */
const DATAVIEW_OBJS_KEY = 'dataviewObjs';

// ─────────────────────────────────────────────────────────────────────────────
//  二、基础设施：脚本目录 & 日志
// ─────────────────────────────────────────────────────────────────────────────

/** 脚本自身所在目录（不是 process.cwd()，即使从别处调用也以脚本位置为准） */
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

/** 脚本目录的上一级目录名 */
const SCRIPT_PARENT_NAME = path.basename(path.dirname(SCRIPT_DIR));

/**
 * 对照表文件名：取「目录名」+.json，具体取哪一级由 RESULT_JSON_NAME_SOURCE 决定。
 * 以下情况回退到 RESULT_JSON_FALLBACK：
 *   - 取不到目录名（例如脚本直接在盘符根目录下）
 *   - 目录名里带了文件名非法字符（\ / : * ? " < > |），过滤后为空
 * @returns name = 最终文件名，source = 参与命名的原始目录名（便于日志排查）
 */
function resolveResultJsonName(): { name: string; source: string } {
  const source = RESULT_JSON_NAME_SOURCE === 'self' ? path.basename(SCRIPT_DIR) : SCRIPT_PARENT_NAME;
  const safe = source.replace(/[\\/:*?"<>|]/g, '').trim();
  const name =
      safe === '' || safe === '.' || safe === '..'
          ? RESULT_JSON_FALLBACK
          : // 目录名本身就带 .json 时不再重复加后缀
          safe.toLowerCase().endsWith('.json')
              ? safe
              : `${safe}.json`;
  return { name, source };
}

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code: string, text: string): string =>
    USE_COLOR ? `\u001B[${code}m${text}\u001B[0m` : text;

const clock = (): string => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

const log = {
  // 用 ASCII 的 >>> 而不是特殊符号，避免旧版 cmd 字体渲染成方块
  section: (title: string) => console.log(`\n${paint('1;36', `>>> ${title}`)}`),
  info: (msg: string) => console.log(`${paint('90', clock())} ${paint('36', '[INFO ]')} ${msg}`),
  ok: (msg: string) => console.log(`${paint('90', clock())} ${paint('32', '[ OK  ]')} ${msg}`),
  warn: (msg: string) => console.log(`${paint('90', clock())} ${paint('33', '[WARN ]')} ${msg}`),
  error: (msg: string) => console.log(`${paint('90', clock())} ${paint('31', '[ERROR]')} ${msg}`),
  detail: (msg: string) => console.log(`${' '.repeat(20)}${paint('90', msg)}`),
};

// ─────────────────────────────────────────────────────────────────────────────
//  三、环境变量：数据库连接信息放在脚本同目录的 .env
// ─────────────────────────────────────────────────────────────────────────────

/** .env 文件名（固定放脚本同目录，和「从哪个目录执行命令」无关） */
const ENV_FILE_NAME = '.env';
/** .env 的绝对路径 */
const ENV_FILE = path.join(SCRIPT_DIR, ENV_FILE_NAME);

/**
 * 读取 .env。
 * 用 Node 自带的 process.loadEnvFile（Node ≥ 20.12 / 21.7 提供），不引第三方 dotenv。
 * 语义与 `node --env-file=.env` 一致：
 *   - 文件不存在时抛错 -> 这里当成「没提供」静默跳过，走下面的默认值，不中断脚本
 *   - 真实环境变量优先：同一个变量已存在于 process.env 时，不会被 .env 覆盖
 *     （所以想临时换库，直接 set DB_NAME=xxx 再运行即可，无需改文件）
 * @returns 是否成功读取到 .env
 */
function loadEnvFile(): boolean {
  // TS 的 Node 类型里可能还没有这个 API，这里用 any 兜住，运行时不存在会走下面的告警分支
  const loader = (process as { loadEnvFile?: (file?: string) => void }).loadEnvFile;
  if (typeof loader !== 'function') {
    log.warn(`当前 Node 不支持 process.loadEnvFile（需 ≥ 20.12），${ENV_FILE_NAME} 将被忽略`);
    return false;
  }
  try {
    loader.call(process, ENV_FILE);
    return true;
  } catch (error) {
    // 文件不存在是常态（比如直接用环境变量跑），不打扰用户
    if (existsSync(ENV_FILE)) {
      log.warn(`读取 ${ENV_FILE_NAME} 失败，将使用真实环境变量与默认值：${String(error)}`);
    }
    return false;
  }
}

const ENV_FILE_LOADED = loadEnvFile();

/** 取环境变量，空白串视为未设置 */
function envValue(key: string): string | undefined {
  const value = process.env[key];
  return value === undefined || value.trim() === '' ? undefined : value.trim();
}

/** mysql2 用的连接配置：.env / 环境变量优先，缺失项用默认值兜底 */
const DB_CONFIG = {
  host: envValue('DB_HOST') ?? '127.0.0.1',
  port: Number(envValue('DB_PORT') ?? 3306) || 3306,
  user: envValue('DB_USER') ?? 'root',
  password: envValue('DB_PASSWORD') ?? '',
  /** 库名，需要和下面 TABLE 里的库名保持一致 */
  database: envValue('DB_NAME') ?? 'xxdl_finance',
  charset: 'utf8mb4',
  /** 连接超时（毫秒） */
  connectTimeout: 10_000,
};

/** 连接目标的描述 + 配置来源，供日志使用（不含密码） */
function describeDbTarget(): string {
  // 环境变量优先级高于 .env，两者都在时说明清楚，方便排查「为什么连的库不对」
  const from = ENV_FILE_LOADED ? `${ENV_FILE_NAME} + 环境变量（环境变量优先）` : '环境变量 / 默认值';
  return `${DB_CONFIG.user}@${DB_CONFIG.host}:${DB_CONFIG.port}/${DB_CONFIG.database}（配置来源：${from}）`;
}

// ─────────────────────────────────────────────────────────────────────────────
//  四、类型定义
// ─────────────────────────────────────────────────────────────────────────────

/** 数据库返回的一行 */
interface TaskRow {
  id: number | string;
  task_id: number | string;
  task_name: string;
  [key: string]: unknown;
}

type TaskStatus =
/** 唯一命中，正常输出 */
    | 'ok'
    /** 命中 0 条 */
    | 'not_found'
    /** 命中多条，且当前环境无法交互询问（或交互被中断） */
    | 'multiple'
    /** 命中多条，用户手动选择不使用任何一条 */
    | 'manual_skip'
    /** 目录名按 . 分割后取不到查询参数 */
    | 'bad_dir_name'
    /** 处理过程中抛异常 */
    | 'error';

/** 对象数组的一项：素材目录 + 处理结果 */
interface TaskItem {
  /** 序号，从 1 开始 */
  index: number;
  /** req.json 的上一级目录名（脚本目录下的一级子目录名） */
  dirName: string;
  /** 目录名按 . 分割后取 DIR_PARAM_INDEX 得到的查询参数 */
  queryParam: string | null;
  /** 结果名：task_id 或「未找到」 */
  resultName: string;
  /** 处理状态 */
  status: TaskStatus | null;
  /** 结果是否来自手动选择（仅内部使用，不写进对照表） */
  pickedManually: boolean;
  /** 实际输出的文件名（相对脚本目录），未输出为 null */
  outputFile: string | null;
  /** storyUid 被替换的处数 */
  storyUidCount: number;
  /** 备注 / 错误信息，通常为空串 */
  message: string;
}

/**
 * 对照表里一条记录的精简形态。
 * 只保留「哪个目录 -> 用了哪条查询参数 -> 结果名 / 输出文件 -> 是否处理成功」这条主线，
 * 其余（文本替换逐项次数、命中的完整行、命中条数等）都只在控制台日志里出现。
 */
function toResultRecord(item: TaskItem) {
  return {
    index: item.index,
    dirName: item.dirName,
    queryParam: item.queryParam,
    resultName: item.resultName,
    status: item.status,
    outputFile: item.outputFile,
    storyUid: item.storyUidCount,
    message: item.message,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  五、第 1 步：扫描素材目录
// ─────────────────────────────────────────────────────────────────────────────

/**
 * 扫描脚本目录下的一级子目录，挑出包含 req.json 的目录。
 * 目录名包含 DIR_SEPARATOR 时，取 DIR_PARAM_INDEX 段作为查询参数；否则完整目录名就是查询参数。
 */
function scanMaterialDirs(): TaskItem[] {
  const items: TaskItem[] = [];
  const dirents = readdirSync(SCRIPT_DIR, { withFileTypes: true });

  for (const dirent of dirents) {
    // 只要目录，忽略文件本身（包括本脚本）
    if (!dirent.isDirectory()) continue;
    // 忽略隐藏目录和明确要跳过的目录
    if (dirent.name.startsWith('.')) continue;
    if (SKIP_DIRS.has(dirent.name)) continue;

    const dirAbsPath = path.join(SCRIPT_DIR, dirent.name);
    const reqAbsPath = path.join(dirAbsPath, REQ_FILE);

    // 没有 req.json 的目录直接不参与
    if (!existsSync(reqAbsPath) || !statSync(reqAbsPath).isFile()) continue;

    // 仅在目录名实际包含分隔符时执行分段规则；无分隔符的目录名本身就是完整任务名称。
    const hasSeparator = dirent.name.includes(DIR_SEPARATOR);
    const segments = hasSeparator ? dirent.name.split(DIR_SEPARATOR) : [];
    const rawParam = hasSeparator
        ? (segments.length > DIR_PARAM_INDEX ? segments[DIR_PARAM_INDEX] : undefined)
        : dirent.name;
    const queryParam = rawParam && rawParam.trim() !== '' ? rawParam.trim() : null;

    items.push({
      index: items.length + 1,
      dirName: dirent.name,
      queryParam,
      resultName: NOT_FOUND,
      status: null,
      pickedManually: false,
      outputFile: null,
      storyUidCount: 0,
      message: queryParam
          ? ''
          : `目录名「${dirent.name}」按「${DIR_SEPARATOR}」分割后取不到下标 ${DIR_PARAM_INDEX} 的字段`,
    });
  }

  // 按目录名排序，保证每次运行顺序一致
  items.sort((a, b) => a.dirName.localeCompare(b.dirName, 'zh-CN'));
  items.forEach((item, i) => {
    item.index = i + 1;
  });
  return items;
}

// ─────────────────────────────────────────────────────────────────────────────
//  六、第 2 步：查库
// ─────────────────────────────────────────────────────────────────────────────

// —— 依赖定位：本地 node_modules 优先，找不到再回退到全局安装 ——
//
// 背景：ESM 的 `import('mysql2/promise')` 只认「当前文件所在目录逐级往上的 node_modules」，
//       既不认 NODE_PATH，也完全不看全局安装的包。所以想用 `pnpm add -g mysql2` 装的包，
//       只能自己解析出它的真实路径再 import —— 下面就是这套解析逻辑。

/** 要加载的包 */
const MYSQL_SPEC = 'mysql2/promise';
/** 本地找不到时，是否回退到全局安装的 mysql2（pnpm add -g mysql2 / npm i -g mysql2） */
const ALLOW_GLOBAL_MYSQL2 = true;
/** 连全局目录都猜不到时，是否调用 pnpm / npm 问它们的全局目录（会起子进程，约几十~几百毫秒） */
const ASK_PACKAGE_MANAGER = true;

/** mysql2 的来源 */
type MysqlSource =
/** 脚本目录逐级往上的 node_modules */
    | 'local'
    /** NODE_PATH 指定的目录 */
    | 'node_path'
    /** 全局安装（pnpm add -g / npm i -g） */
    | 'global';

/** 解析结果 */
interface MysqlLocation {
  /** 入口文件的绝对路径 */
  file: string;
  /** 来自哪里 */
  from: MysqlSource;
  /** 全局安装时记录所在的 node_modules 目录，方便排查 */
  dir: string;
}

/** 来源的中文说法，日志与自检共用 */
const MYSQL_SOURCE_LABEL: Record<MysqlSource, string> = {
  local: '本地 node_modules',
  node_path: 'NODE_PATH 指定目录',
  global: '全局安装',
};

/** NODE_PATH 里配置的目录（CJS 解析会认它，ESM 的 import 不认） */
function nodePathDirs(): string[] {
  return (process.env.NODE_PATH ?? '')
      .split(path.delimiter)
      .map((d) => d.trim())
      .filter(Boolean);
}

/** 判断解析到的文件来自哪里：NODE_PATH 指定 > 候选全局目录 > 本地 */
function classifyMysqlSource(file: string, globalDirs: string[] = []): MysqlSource {
  const isInside = (dir: string): boolean => {
    const prefix = (path.resolve(dir) + path.sep).toLowerCase();
    return file.toLowerCase().startsWith(prefix);
  };
  if (nodePathDirs().some(isInside)) return 'node_path';
  return globalDirs.some(isInside) ? 'global' : 'local';
}

/** 最近一次解析时检查过的全局目录（用于报错时列出来） */
let scannedGlobalDirs: string[] = [];

/** 把若干路径段拼起来，任一段为空则返回 undefined */
function joinIf(...parts: (string | undefined)[]): string | undefined {
  return parts.every((p) => p !== undefined && p !== '')
      ? path.join(...(parts as string[]))
      : undefined;
}

/**
 * 猜出本机可能存在「全局 node_modules」的目录（去重、只保留真实存在的）。
 * 全是经验位置，猜不到也没关系 —— 后面还有问包管理器这一手。
 */
function guessGlobalNodeModules(): string[] {
  const found: string[] = [];
  const add = (dir: string | undefined): void => {
    if (!dir) return;
    const normalized = path.normalize(dir);
    if (!found.includes(normalized) && existsSync(normalized)) found.push(normalized);
  };
  const env = process.env;

  // ① NODE_PATH：ESM 不认它，但里面写的通常就是全局 node_modules，可以直接拿来用
  for (const raw of (env.NODE_PATH ?? '').split(path.delimiter)) add(raw.trim() || undefined);

  // ② npm 全局：优先用 npm 自己的 prefix 配置，再退回各平台默认位置
  add(joinIf(env.npm_config_prefix, 'node_modules'));
  add(joinIf(env.APPDATA, 'npm', 'node_modules')); // Windows 默认
  add(joinIf(env.HOME, '.npm-global', 'lib', 'node_modules'));
  add('/usr/local/lib/node_modules'); // macOS / Linux（brew、官方安装包）
  add('/usr/lib/node_modules');

  // ③ pnpm 全局：$PNPM_HOME/global/<版本号>/node_modules，版本号目录名不稳定，直接列出来
  const pnpmHome = env.PNPM_HOME ?? joinIf(env.LOCALAPPDATA, 'pnpm'); // Windows 默认 %LOCALAPPDATA%\pnpm
  if (pnpmHome) {
    const globalRoot = path.join(pnpmHome, 'global');
    try {
      for (const dirent of readdirSync(globalRoot, { withFileTypes: true })) {
        if (dirent.isDirectory()) add(path.join(globalRoot, dirent.name, 'node_modules'));
      }
    } catch {
      // 没有 global 目录很正常，忽略
    }
  }

  // ④ yarn 全局
  add(joinIf(env.LOCALAPPDATA, 'Yarn', 'Data', 'global', 'node_modules'));
  add(joinIf(env.HOME, '.config', 'yarn', 'global', 'node_modules'));

  // ⑤ Node 自身安装目录旁边（nvm / Windows 官方安装包会把全局包装在这里）
  add(path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules'));
  add(path.join(path.dirname(process.execPath), 'node_modules'));

  return found;
}

/** 直接问 pnpm / npm：你的全局 root 在哪？ */
function askPackageManagerGlobalDirs(): string[] {
  const dirs: string[] = [];
  for (const cmd of ['pnpm', 'npm']) {
    try {
      const out = execFileSync(cmd, ['root', '-g'], {
        encoding: 'utf8',
        timeout: 5_000,
        stdio: ['ignore', 'pipe', 'ignore'],
        // Windows 上 pnpm / npm 是 .cmd，不过一层 shell 找不到
        shell: process.platform === 'win32',
      });
      const dir = out.trim().split(/\r?\n/).pop()?.trim();
      if (dir && existsSync(dir)) {
        const normalized = path.normalize(dir);
        if (!dirs.includes(normalized)) dirs.push(normalized);
      }
    } catch {
      // 没装这个包管理器 / 超时，换下一个
    }
  }
  return dirs;
}

/** 在一批候选「node_modules 目录」里找 mysql2 */
function tryResolveIn(nodeModulesDirs: string[]): MysqlLocation | null {
  const req = createRequire(import.meta.url);
  for (const nodeModulesDir of nodeModulesDirs) {
    // 先确认这个目录里确实有 mysql2，否则 resolve 可能顺着上级目录解析到别处去
    if (!existsSync(path.join(nodeModulesDir, 'mysql2', 'package.json'))) continue;
    try {
      // paths 传「node_modules 的上一级」，Node 会在它下面找 node_modules
      const file = req.resolve(MYSQL_SPEC, { paths: [path.dirname(nodeModulesDir)] });
      const from = classifyMysqlSource(file, scannedGlobalDirs);
      return { file, from, dir: from === 'global' ? nodeModulesDir : '' };
    } catch {
      // 这个候选目录不行，换下一个
    }
  }
  return null;
}

/** 解析 mysql2 的入口文件：本地优先，其次全局 */
function resolveMysql(): MysqlLocation | null {
  // ① 本地：按正常解析规则从脚本目录逐级向上找 node_modules
  //    （createRequire 走的是 CJS 规则，顺带也会认 NODE_PATH，所以这里再分类一次来源）
  try {
    const file = createRequire(import.meta.url).resolve(MYSQL_SPEC);
    return { file, from: classifyMysqlSource(file), dir: '' };
  } catch {
    // 本地没有，继续找全局
  }
  if (!ALLOW_GLOBAL_MYSQL2) return null;

  // ② 全局：先按经验猜目录（命中就不花额外开销）
  scannedGlobalDirs = guessGlobalNodeModules();
  const guessed = tryResolveIn(scannedGlobalDirs);
  if (guessed) return guessed;

  // ③ 还是没命中，才去问 pnpm / npm 它们的全局目录在哪（要起子进程，不便宜，所以放最后）
  if (ASK_PACKAGE_MANAGER) {
    const extra: string[] = [];
    for (const dir of askPackageManagerGlobalDirs()) {
      if (!scannedGlobalDirs.includes(dir)) {
        scannedGlobalDirs.push(dir);
        extra.push(dir);
      }
    }
    if (extra.length > 0) return tryResolveIn(extra);
  }

  return null;
}

/** 动态加载 mysql2（本地优先，全局兜底），缺失时给出人话提示 */
async function loadMysql(): Promise<any> {
  const resolved = resolveMysql();

  if (!resolved) {
    log.error('找不到依赖 mysql2。两种方式任选其一：');
    log.detail('① 在脚本目录安装：pnpm add mysql2');
    log.detail('② 全局安装，让脚本自动回退查找：pnpm add -g mysql2');
    if (ALLOW_GLOBAL_MYSQL2) {
      log.detail(`已检查的全局目录（${scannedGlobalDirs.length} 个）：`);
      if (scannedGlobalDirs.length === 0) {
        log.detail('  （没找到任何全局目录，可用 set NODE_PATH=<全局 node_modules> 手动指定）');
      } else {
        for (const dir of scannedGlobalDirs) log.detail(`  ${dir}`);
      }
    }
    process.exit(1);
  }

  // 用绝对路径 import；像 mysql2 这种 CJS 包再兜一层 require（防止 exports 里 import 条件与 require 条件不一致）
  const reportLoaded = (): void => {
    if (resolved.from === 'local') {
      log.info(`已加载 mysql2（${MYSQL_SOURCE_LABEL[resolved.from]}）：${resolved.file}`);
    } else {
      log.info(`本地没有 mysql2，已改用${MYSQL_SOURCE_LABEL[resolved.from]}的：${resolved.file}`);
      if (resolved.dir) log.detail(`来源目录：${resolved.dir}`);
    }
  };

  try {
    const mod: any = await import(pathToFileURL(resolved.file).href);
    reportLoaded();
    return mod.default ?? mod;
  } catch (importError) {
    try {
      const cjs = createRequire(import.meta.url)(resolved.file);
      reportLoaded();
      return cjs;
    } catch {
      log.error(`加载 mysql2 失败：${resolved.file}`);
      log.detail(String(importError));
      process.exit(1);
    }
  }
}

/** 建立数据库连接 */
async function connectDatabase(): Promise<any> {
  const mysql = await loadMysql();
  log.info(`连接数据库 ${describeDbTarget()}`);
  if (!ENV_FILE_LOADED && !envValue('DB_PASSWORD')) {
    log.warn(
        `没读到 ${ENV_FILE_NAME}，也没有 DB_PASSWORD 环境变量，密码按空处理；` +
        `连接失败请检查脚本同目录的 ${ENV_FILE_NAME}`,
    );
  }
  const conn = await mysql.createConnection(DB_CONFIG);
  log.ok('数据库连接成功');
  return conn;
}

/** 按查询参数取一次数据 */
async function queryRows(conn: any, queryParam: string): Promise<TaskRow[]> {
  // task_type 通过预编译参数传递，类型范围由 TASK_TYPES 集中维护，避免拼接 SQL 条件。
  const [rows] = await conn.query(SQL, [...TASK_TYPES, queryParam]);
  return rows as TaskRow[];
}

// ─────────────────────────────────────────────────────────────────────────────
//  七、交互选择：命中多条时手动挑一条
// ─────────────────────────────────────────────────────────────────────────────

/** 终端交互器 */
interface Picker {
  ask(question: string): Promise<string>;
  close(): void;
}

/** 懒创建的单例交互器；用完必须 close，否则 Node 会一直挂在 stdin 上不退出 */
let picker: Picker | null = null;
let pickerClosed = false;
/** 是否成功拿到过交互能力（用来区分「用户主动跳过」和「环境不支持询问」） */
let interactiveAvailable = false;
/** 非交互环境的提示只打一次 */
let nonInteractiveWarned = false;
/** 选择规则说明只打一次 */
let pickHelpPrinted = false;

function getPicker(): Picker | null {
  if (picker) return picker;
  // 环境不允许交互时返回 null，调用方按「未找到」处理
  if (pickerClosed || !ALLOW_INTERACTIVE_PICK || !process.stdin.isTTY) return null;

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  // Ctrl+C 不直接砍掉整个脚本，改成关掉交互器，剩下的多条候选按「未找到」处理
  rl.on('SIGINT', () => {
    process.stdout.write('\n');
    log.warn('收到 Ctrl+C，已停止交互选择，剩余命中多条的目录将按「未找到」处理');
    closePicker();
  });

  picker = { ask: (question: string) => rl.question(question), close: () => rl.close() };
  interactiveAvailable = true;
  return picker;
}

function closePicker(): void {
  if (!picker) return;
  picker.close();
  picker = null;
  pickerClosed = true;
}

/** 按显示宽度算长度（中文 / 全角算 2 格），保证候选表格对齐 */
function displayWidth(text: string): number {
  const wide = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;
  let width = 0;
  for (const ch of text) width += wide.test(ch) ? 2 : 1;
  return width;
}

function padRight(text: string, width: number): string {
  return text + ' '.repeat(Math.max(0, width - displayWidth(text)));
}

/** 选择规则说明，只打一次 */
function printPickHelpOnce(): void {
  if (pickHelpPrinted) return;
  pickHelpPrinted = true;
  log.info('查询命中多条时会列出候选行，请你手动选择：');
  log.detail('输入序号      -> 采用该条记录，结果名 = 该行 task_id');
  log.detail('输入 0 或回车 -> 不使用任何一条，结果名 = 未找到');
  log.detail('同一个查询参数只问一次，后续相同参数的目录沿用你的选择');
}

/**
 * 在终端里从候选行中挑一条。
 * @returns 选中的行；返回 null 表示「未找到」（主动跳过，或当前环境不支持询问）
 */
async function pickRowFromConsole(item: TaskItem, rows: TaskRow[]): Promise<TaskRow | null> {
  const terminal = getPicker();
  if (!terminal) {
    if (!nonInteractiveWarned) {
      nonInteractiveWarned = true;
      log.warn(`当前不是可交互终端（或已设置 NO_PROMPT=1），命中多条时无法询问，将直接按「${NOT_FOUND}」处理`);
    }
    return null;
  }

  printPickHelpOnce();

  // 候选表格：序号 / id / task_id / task_name（task_name 放最后，中文宽度不影响前面列对齐）
  const idWidth = Math.max(2, ...rows.map((row) => String(row.id ?? '').length));
  const taskIdWidth = Math.max(7, ...rows.map((row) => String(row.task_id ?? '').length));
  log.detail(`  ${padRight('序号', 6)}${padRight('id', idWidth + 2)}${padRight('task_id', taskIdWidth + 2)}task_name`);
  rows.forEach((row, i) => {
    log.detail(
        `  ${padRight(String(i + 1), 6)}${padRight(String(row.id ?? ''), idWidth + 2)}` +
        `${padRight(String(row.task_id ?? ''), taskIdWidth + 2)}${String(row.task_name ?? '')}`,
    );
  });
  log.detail(`  ${padRight('0', 6)}不使用任何一条（结果名 = ${NOT_FOUND}）`);

  // 输错了就重问，直到拿到合法输入
  for (;;) {
    let answer: string;
    try {
      answer = (await terminal.ask(`  ${item.dirName} 请选择序号 [0-${rows.length}]，直接回车 = 0：`)).trim();
    } catch (error) {
      log.warn(`读取输入失败，按「${NOT_FOUND}」处理：${error instanceof Error ? error.message : String(error)}`);
      return null;
    }

    if (answer === '' || answer === '0') return null;
    if (/^\d+$/.test(answer)) {
      const picked = Number(answer);
      if (picked >= 1 && picked <= rows.length) return rows[picked - 1];
    }
    log.warn(`输入无效：「${answer}」，请输入 0 到 ${rows.length} 之间的数字`);
  }
}

/** 命中多条但最终没采用任何一条时，区分「用户主动跳过」和「环境不支持询问」 */
function describeSkip(matchCount: number): { status: TaskStatus; message: string } {
  const canAsk = interactiveAvailable && !pickerClosed;
  return canAsk
      ? { status: 'manual_skip', message: `命中 ${matchCount} 条，手动选择未采用任何一条` }
      : { status: 'multiple', message: `命中 ${matchCount} 条，无法交互询问（非交互终端 / 已中断），按未找到处理` };
}

// ─────────────────────────────────────────────────────────────────────────────
//  八、第 3~5 步：复制文件、文本替换、storyUid / bqcTable 替换
// ─────────────────────────────────────────────────────────────────────────────

/** 已占用的结果名 -> 出现次数，用于重名自动加后缀 */
const usedNames = new Map<string, number>();

/** 结果名去重：第 1 次用原名，之后追加 _2 / _3 ... */
function uniqueResultName(baseName: string): { name: string; duplicated: boolean } {
  const times = (usedNames.get(baseName) ?? 0) + 1;
  usedNames.set(baseName, times);
  return { name: times === 1 ? baseName : `${baseName}_${times}`, duplicated: times > 1 };
}

/** 探测原文使用的缩进（默认 2 空格），尽量少改变文件格式 */
function detectIndent(text: string): string | number {
  const matched = text.match(/\r?\n([ \t]+)"/);
  return matched ? matched[1] : 2;
}

/** 递归地把任意层级下名为 storyUid 的字段值改成 STORY_UID_VALUE，返回命中个数 */
function replaceStoryUidDeep(node: unknown): number {
  let count = 0;
  if (Array.isArray(node)) {
    for (const child of node) count += replaceStoryUidDeep(child);
    return count;
  }
  if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if (Object.hasOwn(obj, STORY_UID_KEY)) {
      obj[STORY_UID_KEY] = STORY_UID_VALUE;
      count += 1;
    }
    for (const child of Object.values(obj)) count += replaceStoryUidDeep(child);
  }
  return count;
}

/**
 * 把 json.dataviewDsModel.bqcTable 里的数据集引用改成占位符：
 *   id / code -> {{datasetId}}
 *   parentId  -> {{datasetPuid}}
 * 只改已经存在的字段（不凭空补字段，避免改变原文结构），返回命中的字段个数。
 * 路径不存在或 bqcTable 不是普通对象时原样返回 0，不影响其他替换逻辑。
 */
function replaceBqcTableDataset(json: unknown): number {
  // 按固定路径逐层下钻，任一环节缺失就直接放弃
  let node: unknown = json;
  for (const key of BQC_TABLE_PATH) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return 0;
    node = (node as Record<string, unknown>)[key];
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return 0;

  const bqcTable = node as Record<string, unknown>;
  let count = 0;
  for (const key of BQC_TABLE_DATASET_ID_KEYS) {
    if (Object.hasOwn(bqcTable, key)) {
      bqcTable[key] = BQC_TABLE_DATASET_ID_VALUE;
      count += 1;
    }
  }
  if (Object.hasOwn(bqcTable, BQC_TABLE_PARENT_ID_KEY)) {
    bqcTable[BQC_TABLE_PARENT_ID_KEY] = BQC_TABLE_DATASET_PUID_VALUE;
    count += 1;
  }
  return count;
}

/**
 * 删除与运行环境绑定的 uid 字段，避免复制素材时把来源面板的 uid 带出去：
 *   - json.uid
 *   - json.dataviewObjs[数组].uid
 * 结构不存在时原样返回 0；返回实际删除的字段个数。
 */
function removeDataviewUidFields(json: unknown): number {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return 0;
  const root = json as Record<string, unknown>;
  let count = 0;

  // ① 根级 uid
  if (Object.hasOwn(root, UID_KEY)) {
    delete root[UID_KEY];
    count += 1;
  }

  // ② dataviewObjs[].uid
  const dataviewObjs = root[DATAVIEW_OBJS_KEY];
  if (Array.isArray(dataviewObjs)) {
    for (const child of dataviewObjs) {
      if (!child || typeof child !== 'object' || Array.isArray(child)) continue;
      const childObj = child as Record<string, unknown>;
      if (Object.hasOwn(childObj, UID_KEY)) {
        delete childObj[UID_KEY];
        count += 1;
      }
    }
  }

  return count;
}

/** JSON 解析失败时的兜底：用正则直接把 storyUid 的值改掉 */
function replaceStoryUidByRegex(text: string): { text: string; count: number } {
  const pattern = new RegExp(
      `("${STORY_UID_KEY}"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|[^,}\\]\\s]+)`,
      'g',
  );
  let count = 0;
  const next = text.replace(pattern, (_whole, prefix: string) => {
    count += 1;
    return `${prefix}"${STORY_UID_VALUE}"`;
  });
  return { text: next, count };
}

/**
 * 处理单个素材：
 *  1. 复制 req.json 到 result/<结果名>.json
 *  2. 读文本 -> 全局字面量替换
 *  3. 按 JSON 解析 -> 递归替换 storyUid -> 替换 bqcTable 的数据集引用 -> 删除根级 / dataviewObjs 的 uid -> 回写
 */
function buildOutputFile(item: TaskItem, resultDir: string): void {
  const srcFile = path.join(SCRIPT_DIR, item.dirName, REQ_FILE);

  const { name, duplicated } = uniqueResultName(item.resultName);
  const outFile = path.join(resultDir, `${name}${path.extname(REQ_FILE)}`);
  const outFileRel = `.${path.sep}${RESULT_DIR}${path.sep}${path.basename(outFile)}`;

  if (duplicated) {
    const note = `结果名「${item.resultName}」重复，已重命名为 ${path.basename(outFile)}`;
    item.message = item.message ? `${item.message}；${note}` : note;
    log.warn(note);
  }

  // ① 复制并改名
  copyFileSync(srcFile, outFile);
  item.outputFile = outFileRel;
  log.ok(`${item.dirName}  ->  ${outFileRel}`);

  // ② 全局文本替换（读字符串，原样替换，大括号保留）
  const origin = readFileSync(outFile, 'utf8');
  let text = origin;
  const stat: { from: string; to: string; count: number }[] = [];
  for (const rule of TEXT_REPLACEMENTS) {
    const count = text.split(rule.from).length - 1;
    if (count > 0) text = text.split(rule.from).join(rule.to);
    stat.push({ from: rule.from, to: rule.to, count });
  }
  // 逐项命中次数只在控制台打印，不写进对照表
  const hitRules = stat.filter((s) => s.count > 0);
  log.detail(
      hitRules.length > 0
          ? `文本替换：${hitRules.map((s) => `${s.from}×${s.count}`).join('、')}`
          : '文本替换：未命中任何替换项',
  );

  // ③ 读为 JSON，递归替换 storyUid
  const indent = detectIndent(text);
  const hadTrailingNewline = /\n$/.test(origin);
  try {
    const json = JSON.parse(text);
    const occurrences = replaceStoryUidDeep(json);
    item.storyUidCount = occurrences;
    // bqcTable 的数据集引用改成占位符（与 storyUid 互不影响，紧跟其后执行）
    const bqcTableCount = replaceBqcTableDataset(json);
    // 删除与来源面板绑定的 uid，避免素材之间串数据
    const removedUidCount = removeDataviewUidFields(json);
    const output = JSON.stringify(json, null, indent) + (hadTrailingNewline ? '\n' : '');
    writeFileSync(outFile, output, 'utf8');
    if (occurrences > 0) {
      log.detail(`storyUid 替换 ${occurrences} 处 -> ${STORY_UID_VALUE}`);
    } else {
      log.warn(`未找到 storyUid 字段：${outFileRel}`);
    }
    if (bqcTableCount > 0) {
      log.detail(
          `bqcTable 替换 ${bqcTableCount} 处 -> ${BQC_TABLE_DATASET_ID_VALUE} / ${BQC_TABLE_DATASET_PUID_VALUE}`,
      );
    } else {
      log.warn(`未找到可替换的 dataviewDsModel.bqcTable 字段：${outFileRel}`);
    }
    if (removedUidCount > 0) {
      log.detail(`uid 删除 ${removedUidCount} 处 -> uid / dataviewObjs[].uid`);
    } else {
      log.warn(`未找到可删除的 uid / dataviewObjs[].uid：${outFileRel}`);
    }
  } catch (error) {
    // 例如原文里有中文当 key 的情况，替换后已不是合法 JSON —— 用正则兜底，保证 storyUid 也改掉
    const fallback = replaceStoryUidByRegex(text);
    item.storyUidCount = fallback.count;
    writeFileSync(outFile, fallback.text, 'utf8');
    item.message = `${item.message ? `${item.message}；` : ''}JSON 解析失败，已用正则兜底处理 storyUid`;
    log.warn(`JSON 解析失败，已用正则兜底（storyUid 替换 ${fallback.count} 处）：${outFileRel}`);
    log.detail(String(error));
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  九、主流程
// ─────────────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const startedAt = Date.now();

  // ---------- 第 1 步：扫描 ----------
  log.section('第 1 步 | 扫描脚本目录下的一级子目录');
  log.info(`脚本目录：${SCRIPT_DIR}`);

  const items = scanMaterialDirs();
  if (items.length === 0) {
    log.warn(`没有找到任何包含 ${REQ_FILE} 的一级子目录，脚本结束。`);
    return;
  }
  log.ok(`共找到 ${items.length} 个素材目录（含 ${REQ_FILE}）`);
  for (const item of items) {
    log.detail(
        `${String(item.index).padStart(2, '0')}. ${item.dirName}/  ->  查询参数：${
            item.queryParam ?? '(取不到，按未找到处理)'
        }`,
    );
  }

  // ---------- 第 2 步：查询 ----------
  log.section(`第 2 步 | 查询 ${TABLE}（task_type IN (${TASK_TYPES.map(type => `'${type}'`).join(', ')}）`);
  log.info(`SQL：${SQL}`);

  const conn = await connectDatabase();
  const cache = new Map<string, TaskRow[]>();
  /** 同一个查询参数的手动选择结果：选过就不再问 */
  const decisions = new Map<string, TaskRow | null>();
  try {
    for (const item of items) {
      if (!item.queryParam) {
        // 只有包含分隔符却无法取到指定段时才会没有查询参数；不包含分隔符时已使用完整目录名。
        item.status = 'bad_dir_name';
        item.resultName = NOT_FOUND;
        log.warn(`${item.dirName} -> ${item.message}，结果名 = ${NOT_FOUND}`);
        continue;
      }

      let rows = cache.get(item.queryParam);
      if (rows) {
        log.info(`「${item.queryParam}」命中缓存，跳过重复查询`);
      } else {
        log.info(`执行查询：参数 ${JSON.stringify([...TASK_TYPES, item.queryParam])}`);
        rows = await queryRows(conn, item.queryParam);
        cache.set(item.queryParam, rows);
      }

      // ① 0 条：直接未找到
      if (rows.length === 0) {
        item.resultName = NOT_FOUND;
        item.status = 'not_found';
        log.warn(`${item.dirName} -> 命中 0 条，结果名 = ${NOT_FOUND}`);
        continue;
      }

      // ② 拿候选行：只有 1 条就直接用；多条则询问用户（同一参数只问一次）
      let chosen: TaskRow | null;
      if (rows.length === 1) {
        chosen = rows[0];
      } else if (decisions.has(item.queryParam)) {
        chosen = decisions.get(item.queryParam) ?? null;
        log.info(
            `「${item.queryParam}」沿用上次的选择：${
                chosen ? `id=${chosen.id}` : `不使用任何一条（${NOT_FOUND}）`
            }`,
        );
      } else {
        log.warn(`${item.dirName} -> 命中 ${rows.length} 条，需要你手动选择`);
        chosen = await pickRowFromConsole(item, rows);
        decisions.set(item.queryParam, chosen);
      }

      // ③ 多条但没采用任何一条
      if (!chosen) {
        const skip = describeSkip(rows.length);
        item.resultName = NOT_FOUND;
        item.status = skip.status;
        item.message = skip.message;
        log.warn(`${item.dirName} -> ${item.message}，结果名 = ${NOT_FOUND}`);
        continue;
      }

      // ④ 采用选中的行，结果名取 RESULT_NAME_COLUMN
      const rawName = chosen[RESULT_NAME_COLUMN];
      item.pickedManually = rows.length > 1;
      // 手动选择的痕迹保留在 message 里（对照表不再单独存整行数据）
      if (item.pickedManually) item.message = `命中 ${rows.length} 条，手动选择 id=${chosen.id}`;

      if (rawName === null || rawName === undefined || String(rawName).trim() === '') {
        item.resultName = NOT_FOUND;
        item.status = 'not_found';
        item.message = `选中行的 ${RESULT_NAME_COLUMN} 为空，按未找到处理`;
        log.warn(`${item.dirName} -> ${item.message}`);
        continue;
      }

      item.resultName = String(rawName).trim();
      item.status = 'ok';
      log.ok(
          `${item.dirName} -> ${item.pickedManually ? `手动选中 id=${chosen.id}，` : '唯一命中，'}` +
          `结果名（${RESULT_NAME_COLUMN}）= ${item.resultName}`,
      );
    }
  } finally {
    // 一定要关掉交互器，否则 Node 会挂在 stdin 上不退出
    closePicker();
    await conn.end().catch(() => undefined);
    log.info('数据库连接已关闭');
  }

  // ---------- 第 3 步：创建 result 目录 ----------
  log.section(`第 3 步 | 复制文件到 ${RESULT_DIR}/ 并重命名`);
  const resultDir = path.join(SCRIPT_DIR, RESULT_DIR);
  if (!existsSync(resultDir)) {
    mkdirSync(resultDir, { recursive: true });
    log.ok(`已创建目录：${RESULT_DIR}/`);
  } else {
    log.info(`目录已存在：${RESULT_DIR}/`);
  }

  // ---------- 第 4~5 步：逐个处理 ----------
  for (const item of items) {
    try {
      buildOutputFile(item, resultDir);
    } catch (error) {
      item.status = 'error';
      item.outputFile = null;
      item.message = `处理失败：${error instanceof Error ? error.message : String(error)}`;
      log.error(`${item.dirName} 处理失败：${item.message}`);
    }
  }

  // ---------- 第 6 步：写对照表 ----------
  log.section('第 6 步 | 写对照表');
  const resultJson = resolveResultJsonName();
  log.info(`脚本目录：${SCRIPT_DIR}`);
  log.info(
      `对照表命名依据（${RESULT_JSON_NAME_SOURCE}）= ${
          RESULT_JSON_NAME_SOURCE === 'parent' ? '脚本目录的上级目录名' : '脚本所在目录自身的名字'
      }：${resultJson.source || '(取不到，已回退)'}`,
  );
  if (resultJson.source !== '' && resultJson.name === RESULT_JSON_FALLBACK) {
    log.warn(`「${resultJson.source}」过滤非法字符后为空，对照表回退为 ${RESULT_JSON_FALLBACK}`);
  }
  const resultJsonPath = path.join(resultDir, resultJson.name);
  // 只写精简后的记录（见 toResultRecord），内部用的字段不进对照表
  const records = items.map(toResultRecord);
  writeFileSync(resultJsonPath, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
  log.ok(`已写出：${RESULT_DIR}/${resultJson.name}（${records.length} 条记录）`);

  // ---------- 汇总 ----------
  const count = (status: TaskStatus) => items.filter((i) => i.status === status).length;
  const manualCount = items.filter((i) => i.pickedManually).length;
  log.section('执行汇总');
  log.info(`素材目录总数      ：${items.length}`);
  log.info(`唯一命中并输出    ：${count('ok')}${manualCount > 0 ? `（其中手动选择 ${manualCount} 个）` : ''}`);
  log.info(`未找到（0 条）    ：${count('not_found')}`);
  log.info(`手动跳过（多条）  ：${count('manual_skip')}`);
  log.info(`无法询问（多条）  ：${count('multiple')}`);
  log.info(`目录名异常        ：${count('bad_dir_name')}`);
  log.info(`处理出错          ：${count('error')}`);
  log.info(`耗时              ：${((Date.now() - startedAt) / 1000).toFixed(2)}s`);

  const problems = items.filter((i) => i.status !== 'ok');
  if (problems.length > 0) {
    log.warn(`以下 ${problems.length} 个目录需要人工确认（详见 ${resultJson.name}）：`);
    for (const item of problems) {
      log.detail(`${item.dirName}  [${item.status}]  -> ${item.outputFile ?? '未输出'}`);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  十、依赖自检模式
// -----------------------------------------------------------------------------
//  用法：node seentao-materials.ts --check-deps
//  给「一键运行.bat」用的：只判断 mysql2 能不能用（本地或全局都算可用）后立刻退出，
//  不连库、不写文件。退出码 0 = 可用，1 = 不可用。
// ─────────────────────────────────────────────────────────────────────────────

if (process.argv.includes('--check-deps')) {
  const location = resolveMysql();
  if (location) {
    log.ok(`mysql2 可用（${MYSQL_SOURCE_LABEL[location.from]}）：${location.file}`);
    process.exit(0);
  }
  log.error('mysql2 不可用：本地 node_modules 与全局安装都没找到');
  log.detail('任选其一：pnpm add mysql2（装到脚本目录） 或 pnpm add -g mysql2（装到全局）');
  if (scannedGlobalDirs.length > 0) {
    log.detail(`已检查的全局目录（${scannedGlobalDirs.length} 个）：`);
    for (const dir of scannedGlobalDirs) log.detail(`  ${dir}`);
  }
  process.exit(1);
}

main().catch((error) => {
  log.error('脚本异常终止');
  log.detail(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
