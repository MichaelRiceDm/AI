// extensions/memory/index.ts —— 项目记忆扩展（第 04 章新增）
//
// 内核冻结后的第一个新能力，全程零内核改动——扩展机制的成立由此得到第一次验证。
// 原理一句话说完：会话开始时读取工作目录下的 AGENT.md，把内容注入 system prompt。
// Agent 的「记忆」并不神秘：对话历史是短期记忆（活在 messages 数组里，进程一退就没），
// AGENT.md 则是长期记忆——一个躺在项目里的普通文件，每次会话开始时被重新注入。
// Claude Code 的 CLAUDE.md、社区通行的 AGENTS.md 规范，用的都是同一招。
//
// 本扩展同时用到 hooks 与 commands 两个注册口，二者靠模块级变量共享状态：
//   registerHook("session_start")：读文件、注入 system prompt（每会话一次）；
//   registerCommand("memory")   ：/memory 随时查看本会话注入了什么。
//
// 生效规则（本框架的稳定口径）：session_start 只在首次向模型提问前执行一次，
// 修改 AGENT.md 后需重启程序才会生效——不做热重载。

import { readFile } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../kernel/extensions.js";

/** 记忆文件名。从当前工作目录读取：记忆属于「项目」，跟着目录走，不跟着程序走 */
const MEMORY_FILE = "AGENT.md";

/** 注入上限（字符）：记忆常驻 system prompt，每轮请求都全量携带（也就每轮都计费）。
 *  与内核工具结果的截断同一思路：任何要进上下文的内容，都得有上限 */
const MAX_MEMORY_CHARS = 8_000;

/** 本会话实际注入的记忆片段；null 表示没有注入。
 *  与 loaded 组合出三种状态：尚未加载 / 已加载但无记忆 / 已加载且有记忆 */
let injected: string | null = null;
/** session_start 是否已执行过（它在首次提问时才触发，不是程序一启动就触发） */
let loaded = false;

/** session_start 钩子：读取 AGENT.md，返回的文本由内核追加进 system prompt */
async function loadMemory(): Promise<string | void> {
  loaded = true;
  let raw: string;
  try {
    raw = await readFile(MEMORY_FILE, "utf-8");
  } catch (err) {
    // 文件不存在是常态（多数目录本来就没有 AGENT.md）：静默跳过，不打扰用户。
    // 其他读取失败（权限不足、路径被同名目录占用……）打印警告后跳过——
    // 记忆是锦上添花的增强，绝不能因为它读不出来就拦住整个会话
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error(
        `[memory] 读取 ${MEMORY_FILE} 失败（本会话不注入记忆）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return;
  }
  const content = raw.trim();
  if (content === "") return; // 空文件视同没有记忆

  const truncated = content.length > MAX_MEMORY_CHARS;
  const capped = truncated
    ? `${content.slice(0, MAX_MEMORY_CHARS)}\n…（${MEMORY_FILE} 过长已截断，原始长度 ${content.length} 字符）`
    : content;
  // 片段带小标题与一句引导语：让模型明确这段内容的来源与效力（标题与 prompts.ts 的分节同款）
  injected = [
    `## 项目记忆（来自 ${MEMORY_FILE}）`,
    "以下是用户为当前项目立下的长期约定，回答与操作时请始终遵循：",
    "",
    capped,
  ].join("\n");
  // 打一行灰色提示（与内核的工具调用行同款配色）：让「记忆已生效」对用户可见。
  // 发生截断时如实报出——提示行谎报「全量注入」，比不提示更糟
  const brief = truncated ? `原 ${content.length} 字符，已截断至 ${MAX_MEMORY_CHARS}` : `${content.length} 字符`;
  console.log(`\x1b[90m  ✦ 已加载项目记忆 ${MEMORY_FILE}（${brief}），/memory 可查看\x1b[0m`);
  return injected;
}

/** /memory 命令：查看本会话注入了什么。三种状态给三种答案，如实回答、不装糊涂 */
function showMemory(): string {
  const lookupPath = path.resolve(MEMORY_FILE);
  if (!loaded) {
    return [
      `项目记忆尚未加载：${MEMORY_FILE} 在你第一次向模型提问时才读取（session_start 切点）。`,
      `查找路径：${lookupPath}`,
    ].join("\n");
  }
  if (injected === null) {
    return [
      `本会话未注入项目记忆：会话开始时未发现 ${lookupPath}（或文件为空 / 读取失败）。`,
      `想让 miniharness 记住项目约定？在该路径创建 ${MEMORY_FILE} 写入约定，然后重启程序——`,
      `记忆只在会话开始时读取一次，运行中创建或修改不会生效。`,
    ].join("\n");
  }
  return [`本会话已注入以下项目记忆（修改 ${MEMORY_FILE} 后重启生效）：`, "", injected].join("\n");
}

// ---------- 扩展入口 ----------

/** 一个扩展同时使用 hook 与 command 两个注册口——注册口可以按需组合，不必只挑一个 */
const memory: Extension = {
  name: "memory",
  register(api) {
    api.registerHook("session_start", loadMemory);
    api.registerCommand("memory", showMemory, "查看本会话注入的项目记忆（AGENT.md）");
  },
};

export default memory;
