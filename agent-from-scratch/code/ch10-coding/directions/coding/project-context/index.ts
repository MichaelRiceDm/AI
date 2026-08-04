// directions/coding/project-context/index.ts —— 项目画像与 /init（第 10 章 · 方向一新增）
//
// ch04 的 memory 扩展注入的是「用户手写的长期约定」（AGENT.md）；本扩展注入的是「自动
// 从项目结构里读出来的画像」——两者互补：一个是人告诉 Agent 的，一个是 Agent 自己看出来的。
// 它做两件事：
//   1. session_start：会话一开始，自动把「项目画像」注入 system prompt——一棵有界的目录树
//      + package.json 的技术栈/脚本。让模型开口第一句话就已经大致知道「这是个什么项目、
//      有哪些代码、能跑哪些命令」，不必每次都从 list_files 一层层摸索。
//   2. /init 命令：扫一遍项目，生成一份 CODING.md 草稿（项目结构 + 技术栈 + 约定占位），
//      对应 Claude Code 的 CLAUDE.md + /init——这是把「项目画像」从「只活在本次会话」沉淀
//      成「留在仓库里、下次 memory 扩展能直接读」的长期记忆的入口。

import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../../kernel/extensions.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", "__pycache__", ".trace"]);
const MAX_TREE_ENTRIES = 200; // 目录树最多列这么多条，避免大项目把画像撑爆
const MAX_TREE_DEPTH = 3; // 只铺到第 3 层——再深对「建立整体印象」帮助不大
const CODING_FILE = "CODING.md";

interface PackageInfo {
  name?: string;
  version?: string;
  scripts: Record<string, string>;
  dependencies: string[];
  devDependencies: string[];
}

/** 读 package.json 的关键信息；没有或坏了都返回 null（当作非 Node 项目处理） */
async function readPackage(cwd: string): Promise<PackageInfo | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(cwd, "package.json"), "utf-8");
  } catch {
    return null;
  }
  try {
    const pkg = JSON.parse(raw) as {
      name?: string;
      version?: string;
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    return {
      name: pkg.name,
      version: pkg.version,
      scripts: pkg.scripts ?? {},
      dependencies: Object.keys(pkg.dependencies ?? {}),
      devDependencies: Object.keys(pkg.devDependencies ?? {}),
    };
  } catch {
    return null;
  }
}

/** 生成一棵有界的目录树文本：跳过 SKIP_DIRS，限制深度与总条目数。
 *  这是给「人和模型都能一眼看懂项目长什么样」用的，不追求完整、只求代表性 */
async function buildTree(root: string): Promise<string> {
  const lines: string[] = [];
  let count = 0;
  async function recur(dir: string, prefix: string, depth: number): Promise<void> {
    if (depth > MAX_TREE_DEPTH || count >= MAX_TREE_ENTRIES) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // 目录在前、文件在后，各自按名排序：输出稳定，便于阅读与 diff
    const dirs = items.filter((i) => i.isDirectory() && !SKIP_DIRS.has(i.name)).sort((a, b) => a.name.localeCompare(b.name));
    const files = items.filter((i) => i.isFile()).sort((a, b) => a.name.localeCompare(b.name));
    for (const d of dirs) {
      if (count >= MAX_TREE_ENTRIES) return;
      lines.push(`${prefix}${d.name}/`);
      count++;
      await recur(path.join(dir, d.name), `${prefix}  `, depth + 1);
    }
    for (const f of files) {
      if (count >= MAX_TREE_ENTRIES) return;
      lines.push(`${prefix}${f.name}`);
      count++;
    }
  }
  await recur(root, "", 1);
  if (count >= MAX_TREE_ENTRIES) lines.push(`…（条目过多，仅显示前 ${MAX_TREE_ENTRIES} 条）`);
  return lines.join("\n");
}

/** 把 package.json 信息渲染成「技术栈/脚本」小结 */
function formatStack(pkg: PackageInfo | null): string {
  if (!pkg) return "未发现 package.json（可能不是 Node 项目）。";
  const lines: string[] = [];
  if (pkg.name) lines.push(`项目名：${pkg.name}${pkg.version ? ` v${pkg.version}` : ""}`);
  const scripts = Object.keys(pkg.scripts);
  lines.push(`可用脚本（npm run）：${scripts.length > 0 ? scripts.join("、") : "无"}`);
  lines.push(`运行时依赖：${pkg.dependencies.length > 0 ? pkg.dependencies.join("、") : "无"}`);
  lines.push(`开发依赖：${pkg.devDependencies.length > 0 ? pkg.devDependencies.join("、") : "无"}`);
  return lines.join("\n");
}

/** 组装完整的项目画像文本（session_start 注入与 /init 生成 CODING.md 都用它） */
async function buildProfile(cwd: string): Promise<{ pkg: PackageInfo | null; tree: string; stack: string }> {
  const pkg = await readPackage(cwd);
  const tree = await buildTree(cwd);
  return { pkg, tree, stack: formatStack(pkg) };
}

/** session_start：把项目画像注入 system prompt。带小标题（与 prompts.ts / memory 同款风格），
 *  让模型清楚这段是「自动读出来的项目结构」，而非用户指令 */
async function injectProfile(): Promise<string | void> {
  const cwd = process.cwd();
  const { tree, stack } = await buildProfile(cwd);
  console.log("\x1b[90m  ⌂ 已注入项目画像（目录树 + package.json 技术栈），/init 可生成 CODING.md\x1b[0m");
  return [
    "## 项目画像（会话开始时自动生成）",
    "以下是当前项目的结构与技术栈快照，帮助你快速建立整体印象；需要细节时仍用工具去读：",
    "",
    "### 技术栈与脚本",
    stack,
    "",
    "### 目录结构（有界）",
    "```",
    tree,
    "```",
  ].join("\n");
}

/** /init：扫库生成 CODING.md 草稿。已存在则不覆盖（避免抹掉用户已经维护的内容）——
 *  与 Claude Code 的 /init 生成 CLAUDE.md 同一意图：把项目画像沉淀成仓库里的长期记忆 */
async function runInit(): Promise<string> {
  const cwd = process.cwd();
  const target = path.join(cwd, CODING_FILE);
  try {
    await stat(target);
    return `${CODING_FILE} 已存在（${target}），未覆盖。如需重新生成，请先删除或重命名旧文件。`;
  } catch {
    // 不存在：正常生成
  }
  const { pkg, tree, stack } = await buildProfile(cwd);
  const draft = [
    `# ${pkg?.name ?? "项目"} 开发指南（/init 自动生成的草稿）`,
    "",
    "> 这是 miniharness coding 方向的 `/init` 命令自动生成的草稿，请据实增删。",
    "> 它与 `AGENT.md` 互补：本文件偏「项目是什么、怎么跑」，`AGENT.md` 偏「你希望 Agent 遵守什么」。",
    "",
    "## 技术栈与常用命令",
    "",
    stack,
    "",
    "## 项目结构",
    "",
    "```",
    tree,
    "```",
    "",
    "## 开发约定（请补充）",
    "",
    "- 代码风格：TODO",
    "- 提交前必做：TODO（例如 `npm run typecheck && npm run test`）",
    "- 其他需要 Agent 知道的约定：TODO",
    "",
  ].join("\n");
  await writeFile(target, draft, "utf-8");
  return [
    `已生成 ${CODING_FILE} 草稿：${target}`,
    "",
    "这是一份自动生成的草稿，建议你补全「开发约定」一节后提交到仓库。",
    "下次会话若把它内容并入 AGENT.md（或直接让 memory 扩展读取），Agent 就有了持久的项目记忆。",
  ].join("\n");
}

// ---------- 扩展入口 ----------

const projectContext: Extension = {
  name: "project-context",
  register(api) {
    api.registerHook("session_start", injectProfile);
    api.registerCommand("init", runInit, `扫描项目并生成 ${CODING_FILE} 草稿（项目结构 + 技术栈）`);
  },
};

export default projectContext;
