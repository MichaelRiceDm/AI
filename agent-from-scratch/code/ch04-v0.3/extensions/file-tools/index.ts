// extensions/file-tools/index.ts —— 首个内置扩展包：edit_file / write_file（第 03 章新增）
//
// 扩展机制的第一次实战：给模型补上「改文件」的能力，而 kernel/ 一行未动。
// 为什么这两个工具不进内核？内核只保证「能长出工具」，不预设「该有哪些工具」——
// 第 02 章的三个基础工具进内核是历史原因（当时还没有扩展机制），从本章起，
// 一切新能力都以扩展交付。这个文件同时是你日后写自己扩展的模板。
//
// 安全提示：两个工具都会直接写入你的真实磁盘，而权限确认层要到第 06 章才有。
// 与 run_command 一样，请只在可信目录、且有版本管理（如 git）可回滚的项目里使用。

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../kernel/extensions.js";
import type { ToolDef } from "../../kernel/llm.js";

/** edit_file 拒改阈值（字节）：与内核 read_file 的拒读阈值同一量级，超大文件不做整体读写 */
const MAX_FILE_BYTES = 256 * 1024;

// ---------- 工具一：edit_file（精确字符串替换） ----------
// 「old_string 必须唯一」是这个工具的灵魂：宁可报错让模型补足上下文重试，
// 也不能猜测用户想改哪一处——改错地方比改不了危害大得多。Claude Code 的
// Edit 工具用的是同一套约束。

const editFileDef: ToolDef = {
  name: "edit_file",
  description:
    "对文本文件做精确修改：把文件中唯一出现的 old_string 整体替换为 new_string。" +
    "old_string 必须与文件现有内容逐字符一致、且在文件中只出现一次，否则返回错误。" +
    "修改前请先用 read_file 查看文件当前内容。",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "要修改的文件路径" },
      old_string: { type: "string", description: "要被替换的原文，必须在文件中唯一出现" },
      new_string: { type: "string", description: "替换后的新文本，可为空字符串（表示删除 old_string）" },
    },
    required: ["path", "old_string", "new_string"],
  },
};

async function runEditFile(input: Record<string, unknown>): Promise<string> {
  const p = input.path;
  const oldStr = input.old_string;
  const newStr = input.new_string;
  // 沿用内核工具的惯例：入参问题、可预见的失败都返回错误字符串，交给模型自我纠正
  if (typeof p !== "string" || p === "") return "错误：path 参数必须是非空字符串";
  if (typeof oldStr !== "string" || oldStr === "") return "错误：old_string 参数必须是非空字符串";
  if (typeof newStr !== "string") return "错误：new_string 参数必须是字符串（可为空字符串）";
  if (oldStr === newStr) return "错误：old_string 与 new_string 相同，无需替换";

  let info;
  try {
    info = await stat(p);
  } catch {
    return `错误：文件 ${p} 不存在。若要新建文件请改用 write_file`;
  }
  if (info.isDirectory()) return `错误：${p} 是目录，不能编辑`;
  if (info.size > MAX_FILE_BYTES) {
    return `错误：文件过大（${info.size} 字节，上限 ${MAX_FILE_BYTES} 字节），拒绝整体读写。建议改用 run_command 处理`;
  }

  const content = await readFile(p, "utf-8");
  // 用 split 数出现次数：0 次改不了，多于 1 次不知道该改哪处，都如实告诉模型该怎么补救
  const count = content.split(oldStr).length - 1;
  if (count === 0) {
    return (
      `错误：在 ${p} 中找不到 old_string。请先用 read_file 查看当前内容——` +
      `old_string 必须与文件内容逐字符一致（包括空格、换行与缩进）。` +
      `另外注意：Windows 文件常用 CRLF（\\r\\n）行尾，跨行匹配失败时请检查换行符差异`
    );
  }
  if (count > 1) {
    return (
      `错误：old_string 在 ${p} 中出现了 ${count} 处，无法确定要改哪一处。` +
      `请在 old_string 里带上前后几行内容作为上下文，使其唯一`
    );
  }
  // 不用 String.replace：它会把 new_string 里的 $$、$& 等解释为特殊替换模式，悄悄写错内容。
  // split/join 保证逐字写入（上面已校验恰好 1 处匹配，两者语义等价）
  await writeFile(p, content.split(oldStr).join(newStr), "utf-8");
  return `已完成修改：${p} 中的 1 处 old_string 已替换为 new_string`;
}

// ---------- 工具二：write_file（创建或整体覆盖） ----------

const writeFileDef: ToolDef = {
  name: "write_file",
  description:
    "创建新文件，或用给定内容整体覆盖已有文件；父目录不存在时自动创建。" +
    "适合新建文件或整文件重写；对已有文件做局部修改请优先使用 edit_file。" +
    "覆盖会丢弃文件原有内容，使用前确认路径正确。",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "要写入的文件路径" },
      content: { type: "string", description: "文件的完整内容（UTF-8 文本）" },
    },
    required: ["path", "content"],
  },
};

async function runWriteFile(input: Record<string, unknown>): Promise<string> {
  const p = input.path;
  const content = input.content;
  if (typeof p !== "string" || p === "") return "错误：path 参数必须是非空字符串";
  if (typeof content !== "string") return "错误：content 参数必须是字符串";

  // 记录文件是否已存在：只为把「创建」和「覆盖」如实告诉模型（覆盖是更危险的动作）
  let existed = false;
  try {
    const info = await stat(p);
    if (info.isDirectory()) return `错误：${p} 是已存在的目录，不能作为文件写入`;
    existed = true;
  } catch {
    // 文件不存在：正常的新建场景
  }

  await mkdir(path.dirname(p), { recursive: true });
  await writeFile(p, content, "utf-8");
  const bytes = Buffer.byteLength(content, "utf-8");
  return existed ? `已覆盖写入 ${p}（${bytes} 字节）` : `已创建 ${p}（${bytes} 字节）`;
}

// ---------- 扩展入口 ----------

/** 扩展的全部对外形态：一个名字 + 一个 register。加载时内核会把 ExtensionAPI 递进来 */
const fileTools: Extension = {
  name: "file-tools",
  register(api) {
    api.registerTool(editFileDef, runEditFile);
    api.registerTool(writeFileDef, runWriteFile);
  },
};

export default fileTools;
