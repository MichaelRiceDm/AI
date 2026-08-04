// tools.ts —— 工具注册表（第 02 章新增，第 03 章升级为注册表）
//
// 工具是 Agent 的「手」。内核自带三个基础工具（read_file / list_files / run_command）。
// 诚实地说：只有 read_file / list_files 是只读的；run_command 能执行任意 shell 命令，
// 并不只读。我们刻意让它在第 06 章权限层就绪之前保持「裸奔」——亲身体会过模型
// 直接操作真实机器的不安，才能理解权限确认层为什么必要（呼应 README 的安全提示）。
// 专门的写文件、改文件工具（edit_file / write_file）本章起由 extensions/file-tools
// 扩展包提供——它们不进内核，为的是立下规矩：内核只保证「能长出工具」，
// 不预设「该有哪些工具」，此后一切新能力都以扩展交付。
//
// 两条贯穿全课程的设计原则，在这里第一次出现：
//   1. 工具结果永远是字符串，出错也返回字符串而不是抛异常——把错误信息交还给模型，
//      它通常能读懂并自我纠正（换参数重试、换工具）。这是 Agent Loop 韧性的来源；
//   2. 所有输出统一截断，防止一个大文件把上下文窗口撑爆（token 预算的系统化管理见第 05 章）。

import { exec } from "node:child_process";
import { readFile, readdir, stat } from "node:fs/promises";
import * as path from "node:path";
import type { ToolDef } from "./llm.js";

/** 一个工具 = 给模型看的定义（def）+ 给 Node 执行的实现（run） */
export interface Tool {
  def: ToolDef;
  run(input: Record<string, unknown>): Promise<string>;
}

/** 单个工具结果的输出上限（字符）。粗略估算 1 token ≈ 1~4 字符 */
const MAX_RESULT_CHARS = 8_000;
/** read_file 拒读阈值（字节）：超过就引导模型换策略，而不是硬塞进上下文 */
const MAX_FILE_BYTES = 256 * 1024;
/** list_files 返回条目上限 */
const MAX_ENTRIES = 500;
/** run_command 超时（毫秒）：防止模型跑出一个永不结束的命令卡死整个循环 */
const COMMAND_TIMEOUT_MS = 30_000;
/** 递归遍历时跳过的目录：体积巨大且几乎不含模型需要的信息 */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", "__pycache__"]);

function truncate(text: string): string {
  if (text.length <= MAX_RESULT_CHARS) return text;
  return `${text.slice(0, MAX_RESULT_CHARS)}\n...[输出过长已截断，原始长度 ${text.length} 字符]`;
}

// ---------- 工具一：read_file ----------

const readFileTool: Tool = {
  def: {
    name: "read_file",
    description:
      "读取指定路径的文本文件并返回内容，适合查看源代码、配置文件等。" +
      "过大的文件会被拒绝并给出替代建议。",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "文件路径（相对当前目录或绝对路径）" },
      },
      required: ["path"],
    },
  },
  async run(input) {
    const p = input.path;
    // 入参校验失败同样返回字符串：模型看到错误描述后会自行修正参数
    if (typeof p !== "string" || p === "") return "错误：path 参数必须是非空字符串";
    const info = await stat(p);
    if (info.isDirectory()) return `错误：${p} 是目录，请改用 list_files`;
    if (info.size > MAX_FILE_BYTES) {
      // 拒读时给出「下一步怎么办」：好的错误信息是写给模型看的操作指引
      return (
        `错误：文件过大（${info.size} 字节，上限 ${MAX_FILE_BYTES} 字节），拒绝整体读取。` +
        `建议改用 run_command 查看片段，如 head、tail、grep / findstr 等命令`
      );
    }
    return truncate(await readFile(p, "utf-8"));
  },
};

// ---------- 工具二：list_files ----------

const listFilesTool: Tool = {
  def: {
    name: "list_files",
    description:
      "递归列出目录下的文件与子目录（自动跳过 node_modules、.git 等），目录以 / 结尾。" +
      "不传 path 时列出当前工作目录。通常是了解一个项目的第一步。",
    input_schema: {
      type: "object",
      properties: {
        path: { type: "string", description: "目录路径，默认为当前目录" },
      },
    },
  },
  async run(input) {
    const root = typeof input.path === "string" && input.path !== "" ? input.path : ".";
    const entries: string[] = [];
    await walk(root, root, entries);
    if (entries.length === 0) return `目录 ${root} 为空`;
    const capped = entries.length > MAX_ENTRIES;
    const shown = entries.slice(0, MAX_ENTRIES).join("\n");
    return truncate(capped ? `${shown}\n...[条目过多，仅显示前 ${MAX_ENTRIES} 条]` : shown);
  },
};

/** 深度优先遍历，收集相对 root 的路径；达到上限后提前返回，避免无谓的磁盘 IO */
async function walk(root: string, dir: string, entries: string[]): Promise<void> {
  if (entries.length > MAX_ENTRIES) return;
  const items = await readdir(dir, { withFileTypes: true });
  for (const item of items) {
    if (entries.length > MAX_ENTRIES) return;
    const full = path.join(dir, item.name);
    const rel = path.relative(root, full);
    if (item.isDirectory()) {
      if (SKIP_DIRS.has(item.name)) continue;
      entries.push(`${rel}/`);
      await walk(root, full, entries);
    } else {
      entries.push(rel);
    }
  }
}

// ---------- 工具三：run_command ----------

const runCommandTool: Tool = {
  def: {
    name: "run_command",
    description:
      "在系统 shell 中执行一条命令，返回 stdout 与 stderr（30 秒超时）。" +
      "适合运行测试、查看 git 状态、搜索文本等。命令在用户的真实机器上执行，务必谨慎，" +
      "不要执行删除、覆盖等破坏性操作。",
    input_schema: {
      type: "object",
      properties: {
        command: { type: "string", description: "要执行的 shell 命令" },
      },
      required: ["command"],
    },
  },
  run(input) {
    const command = input.command;
    if (typeof command !== "string" || command === "") {
      return Promise.resolve("错误：command 参数必须是非空字符串");
    }
    // exec 在命令失败（非零退出码 / 超时）时回调 err，我们把它接住转成普通字符串——
    // 「命令失败」对模型是有用的反馈信息，不是需要中断循环的程序异常
    return new Promise((resolve) => {
      exec(command, { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
        const parts: string[] = [];
        if (stdout.trim() !== "") parts.push(stdout);
        if (stderr.trim() !== "") parts.push(`--- stderr ---\n${stderr}`);
        const output = parts.join("\n");
        if (err) {
          resolve(truncate(`命令执行失败：${err.message}\n${output}`));
        } else {
          resolve(truncate(output === "" ? "(命令执行成功，无输出)" : output));
        }
      });
    });
  },
};

// ---------- 注册表：内核内外的工具都从这一个入口长出来 ----------
// 第 02 章这里是一个写死的数组；本章升级为注册表——扩展通过 kernel/extensions.ts 的
// registerTool 注册新工具，与内核自带工具完全同权：一样出现在每次请求的定义列表里，
// 一样按名分发执行。「定义列表 + 按名分发」的结构本身没有变。

const tools = new Map<string, Tool>();

/** 注册一个工具。重名直接抛错——两个同名工具会让模型的调用变成抽奖，宁可启动即失败 */
export function registerTool(tool: Tool): void {
  if (tools.has(tool.def.name)) throw new Error(`工具 "${tool.def.name}" 已注册，不允许重名`);
  tools.set(tool.def.name, tool);
}

// 内核自带的三个基础工具也走同一个注册入口：内核不给自己开特殊通道
registerTool(readFileTool);
registerTool(listFilesTool);
registerTool(runCommandTool);

/** 所有已注册工具的定义，随每次请求发给模型。每次现取而非缓存快照——
 *  请求发出前注册的工具都能生效（第 08 章 MCP 的动态注册依赖这一点） */
export function toolDefs(): ToolDef[] {
  return [...tools.values()].map((t) => t.def);
}

/** 按名称执行工具。任何异常都转成字符串返回，让模型有机会自我纠正 */
export async function runTool(name: string, input: Record<string, unknown>): Promise<string> {
  const tool = tools.get(name);
  if (!tool) {
    return `错误：未知工具 "${name}"（可用工具：${[...tools.keys()].join("、")}）`;
  }
  try {
    return await tool.run(input);
  } catch (err) {
    return `工具 ${name} 执行出错：${err instanceof Error ? err.message : String(err)}`;
  }
}
