// directions/coding/code-search/index.ts —— 代码检索工具包（第 10 章 · 方向一新增）
//
// 这是「在冻结的 v1.0 基座上做产品化」的第一块拼图：给通用 Agent 补上两件编程专用的
// 「手」——grep（按正则搜代码内容）与 glob（按文件名模式找文件）。和之前所有能力一样，
// 它是一个普通扩展，kernel/ 一行未动。
//
// 为什么不让模型直接 run_command 手搓 `grep -rn ...`？三个理由，也是本章的教学点：
//   1. 跨平台：Windows 没有 grep，PowerShell 的 Select-String 语法又完全不同——
//      结构化工具把「查找」这件事的接口统一了，模型不必猜自己跑在什么 shell 上；
//   2. 可截断：手搓命令的输出无上限，一个 node_modules 递归搜索能瞬间打爆上下文窗口。
//      这里对结果条数、单行宽度、总字符数三重设限，把「查找」的成本关进笼子里；
//   3. 输出稳定：`文件:行号:命中行` 是固定契约，模型每次拿到的格式都一样，好解析、好定位。
//
// 【设计原则：契约稳定、引擎可换（D22 ⑦）】
// 工具的 input_schema 与返回文本格式（`文件:行号:命中行`）是对模型的**契约**，一旦发布
// 就不该改；底层怎么遍历目录、怎么匹配，全是**实现细节**，收敛在下面两个 run 函数内部。
// 本章交付的是纯 JS「教学版」引擎（目录遍历 + RegExp）；日后想换成 ripgrep 这类高性能
// 引擎，只需重写 run 内部，契约、内核、其余扩展、system prompt 全部零改动——本章末尾的
// 延伸练习正是让你亲手验证这一点。

import { readFile, readdir, stat } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../../kernel/extensions.js";
import type { ToolDef } from "../../../kernel/llm.js";

// ---------- 各种上限：任何要进上下文的内容都得有天花板 ----------
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", "__pycache__", ".trace"]);
const MAX_FILE_BYTES = 512 * 1024; // 超过此大小的文件跳过：大概率是构建产物或二进制
const MAX_LINE_WIDTH = 300; // 单行最多打印这么宽：防一行压缩过的代码撑爆输出
const GREP_DEFAULT_MAX = 100; // grep 默认返回条数
const GREP_HARD_MAX = 300; // grep 条数硬上限：入参传再大也不超过它
const GLOB_DEFAULT_MAX = 200;
const GLOB_HARD_MAX = 500;
const MAX_CONTEXT_LINES = 3; // 上下文行数上限（每侧）
const MAX_OUTPUT_CHARS = 8_000; // 与内核工具结果同一量级的总字符上限

/** 递归遍历 root 下的普通文件，对每个文件回调 (绝对路径, 相对 root 的 posix 路径)。
 *  跳过 SKIP_DIRS 与超大文件。回调返回 false 时提前终止整个遍历（用于命中上限后收手）。
 *  —— 这是两个工具共用的唯一「引擎」入口，替换搜索实现时也只动它与下面两个 run */
async function walkFiles(
  root: string,
  onFile: (abs: string, rel: string) => Promise<boolean> | boolean,
): Promise<void> {
  let stopped = false;
  async function recur(dir: string): Promise<void> {
    if (stopped) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // 某个子目录读不了（权限等）：跳过，不因为一处失败中断整次搜索
    }
    for (const item of items) {
      if (stopped) return;
      const abs = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (SKIP_DIRS.has(item.name)) continue;
        await recur(abs);
      } else if (item.isFile()) {
        const rel = path.relative(root, abs).split(path.sep).join("/");
        const keepGoing = await onFile(abs, rel);
        if (keepGoing === false) stopped = true;
      }
    }
  }
  await recur(root);
}

/** 单行截断：过宽的行只显示前 MAX_LINE_WIDTH 个字符 */
function clipLine(line: string): string {
  return line.length > MAX_LINE_WIDTH ? `${line.slice(0, MAX_LINE_WIDTH)}…` : line;
}

/** 粗判二进制：读到 NUL 字节就当二进制跳过，避免把可执行文件塞进上下文 */
function looksBinary(text: string): boolean {
  return text.includes("\u0000"); // NUL 字节是文本文件里几乎不会出现、二进制文件里很常见的信号
}

// ---------- 工具一：grep（正则搜内容） ----------

const grepDef: ToolDef = {
  name: "grep",
  description:
    "在项目文件里按正则表达式搜索内容，返回「文件:行号:命中行」列表，是定位代码的首选工具。" +
    "自动跳过 node_modules/.git 等目录，结果有条数上限，不会打爆上下文。" +
    "适合回答「XX 定义在哪」「哪些文件用到了 YY」这类问题——优先用它，不要用 run_command 手搓 grep。",
  input_schema: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "JavaScript 正则表达式（如 function\\s+add、TODO）" },
      path: { type: "string", description: "搜索起点目录，默认当前目录" },
      ignore_case: { type: "boolean", description: "是否忽略大小写，默认 false" },
      context_lines: { type: "number", description: `命中行上下各附带几行上下文（0~${MAX_CONTEXT_LINES}），默认 0` },
      max_results: { type: "number", description: `最多返回多少条命中，默认 ${GREP_DEFAULT_MAX}，上限 ${GREP_HARD_MAX}` },
    },
    required: ["pattern"],
  },
};

async function runGrep(input: Record<string, unknown>): Promise<string> {
  const pattern = input.pattern;
  if (typeof pattern !== "string" || pattern === "") return "错误：pattern 参数必须是非空字符串";
  const root = typeof input.path === "string" && input.path !== "" ? input.path : ".";
  const ignoreCase = input.ignore_case === true;
  const context = clampInt(input.context_lines, 0, 0, MAX_CONTEXT_LINES);
  const maxResults = clampInt(input.max_results, GREP_DEFAULT_MAX, 1, GREP_HARD_MAX);

  let re: RegExp;
  try {
    re = new RegExp(pattern, ignoreCase ? "i" : "");
  } catch (err) {
    return `错误：pattern 不是合法的正则表达式：${err instanceof Error ? err.message : String(err)}`;
  }

  try {
    await stat(root);
  } catch {
    return `错误：路径 ${root} 不存在`;
  }

  const blocks: string[] = []; // 每个命中对应一段文本（含上下文）
  let matchCount = 0;
  let fileHitCount = 0;
  let truncated = false;

  await walkFiles(root, async (abs, rel) => {
    let info;
    try {
      info = await stat(abs);
    } catch {
      return true;
    }
    if (info.size > MAX_FILE_BYTES) return true; // 跳过超大文件
    let raw: string;
    try {
      raw = await readFile(abs, "utf-8");
    } catch {
      return true;
    }
    if (looksBinary(raw)) return true;

    const lines = raw.split(/\r?\n/);
    let fileCounted = false; // 本文件是否已计入 fileHitCount
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      // 在「首次命中」这一刻就把当前文件计入：这样即便下面因触顶提前 return，
      // 包含最后一条命中的这个文件也不会被漏计（放到回调末尾统计会漏）
      if (!fileCounted) {
        fileHitCount++;
        fileCounted = true;
      }
      const parts: string[] = [];
      // 上文
      for (let c = Math.max(0, i - context); c < i; c++) parts.push(`${rel}-${c + 1}-${clipLine(lines[c])}`);
      // 命中行（用冒号，与上下文行的连字符区分开——沿用真实 grep 的约定）
      parts.push(`${rel}:${i + 1}:${clipLine(lines[i])}`);
      // 下文
      for (let c = i + 1; c <= Math.min(lines.length - 1, i + context); c++) parts.push(`${rel}-${c + 1}-${clipLine(lines[c])}`);
      blocks.push(parts.join("\n"));
      matchCount++;
      if (matchCount >= maxResults) {
        truncated = true;
        return false; // 命中上限：通知 walkFiles 收手
      }
    }
    return true;
  });

  if (matchCount === 0) return `未找到匹配 /${pattern}/${ignoreCase ? "i" : ""} 的内容（搜索范围：${root}）`;
  const sep = context > 0 ? "\n--\n" : "\n";
  const header = `在 ${fileHitCount} 个文件中找到 ${matchCount} 处匹配${truncated ? `（已达上限 ${maxResults}，可能还有更多）` : ""}：`;
  return capOutput(`${header}\n${blocks.join(sep)}`);
}

// ---------- 工具二：glob（按文件名模式找文件） ----------

const globDef: ToolDef = {
  name: "glob",
  description:
    "按 glob 模式列出匹配的文件路径（如 src/**/*.ts、**/*.test.js），返回相对路径列表。" +
    "支持 ** 匹配任意层目录、* 匹配单层内任意字符、? 匹配单个字符。" +
    "适合「项目里有哪些测试文件」「所有的 .ts 源码在哪」这类按文件名找文件的问题。",
  input_schema: {
    type: "object",
    properties: {
      pattern: { type: "string", description: "glob 模式，如 src/**/*.ts" },
      path: { type: "string", description: "匹配的起点目录，默认当前目录" },
      max_results: { type: "number", description: `最多返回多少个文件，默认 ${GLOB_DEFAULT_MAX}，上限 ${GLOB_HARD_MAX}` },
    },
    required: ["pattern"],
  },
};

async function runGlob(input: Record<string, unknown>): Promise<string> {
  const pattern = input.pattern;
  if (typeof pattern !== "string" || pattern === "") return "错误：pattern 参数必须是非空字符串";
  const root = typeof input.path === "string" && input.path !== "" ? input.path : ".";
  const maxResults = clampInt(input.max_results, GLOB_DEFAULT_MAX, 1, GLOB_HARD_MAX);

  const re = globToRegExp(pattern);
  try {
    await stat(root);
  } catch {
    return `错误：路径 ${root} 不存在`;
  }

  const matches: string[] = [];
  let truncated = false;
  await walkFiles(root, (_abs, rel) => {
    if (re.test(rel)) {
      matches.push(rel);
      if (matches.length >= maxResults) {
        truncated = true;
        return false;
      }
    }
    return true;
  });

  if (matches.length === 0) return `未找到匹配 ${pattern} 的文件（搜索范围：${root}）`;
  const header = `匹配 ${pattern} 的文件共 ${matches.length} 个${truncated ? `（已达上限 ${maxResults}）` : ""}：`;
  return capOutput(`${header}\n${matches.join("\n")}`);
}

/** 极简 glob → 正则：把最常用的 **、*、? 三个通配符翻译成正则，其余字符按字面量转义。
 *  刻意不追求 100% 兼容 POSIX glob——够教学、够日常用即可（升级引擎时这里会被整个替换）。
 *  语义：** 跨目录任意匹配、* 单层内任意匹配、? 单个非分隔符字符 */
function globToRegExp(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        // `**/` 视为「零或多层目录」，让 src/**/*.ts 也能匹配 src/a.ts
        if (glob[i + 2] === "/") {
          re += "(?:.*/)?";
          i += 2;
        } else {
          re += ".*";
          i += 1;
        }
      } else {
        re += "[^/]*"; // 单个 * 不跨目录分隔符
      }
    } else if (c === "?") {
      re += "[^/]";
    } else if (".+^${}()|[]\\".includes(c)) {
      re += `\\${c}`; // 正则元字符按字面量转义
    } else {
      re += c;
    }
  }
  return new RegExp(`^${re}$`);
}

// ---------- 公共小工具 ----------

/** 把入参解析成落在 [min, max] 区间内的整数，非法值回退到 fallback */
function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? Math.floor(v) : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** 总字符上限截断：与 kernel/tools.ts 的 truncate 同一思路，防单次结果过大 */
function capOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n…[结果过长已截断，请缩小 pattern 或 path 范围后重试]`;
}

// ---------- 扩展入口 ----------

const codeSearch: Extension = {
  name: "code-search",
  register(api) {
    api.registerTool(grepDef, runGrep);
    api.registerTool(globDef, runGlob);
  },
};

export default codeSearch;
