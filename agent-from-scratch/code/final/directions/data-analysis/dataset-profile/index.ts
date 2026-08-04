// directions/data-analysis/dataset-profile/index.ts —— 数据集画像（第 11 章 · 方向二新增）
//
// 对标 ch10 方向一的 project-context，但更轻量：会话一开始，自动扫一遍数据目录，
// 把「这里有哪些数据文件、每个多少行、有哪些列、各是什么类型」注入 system prompt。
// 模型开口第一句话就知道手上有什么数据，不必先来一轮 list_files + load_csv 试探。
//
// 【与 load_csv 的分工：画像是目录，schema 才是正文】
// 画像刻意只给「文件清单 + 行列数 + 列名和类型」，**不给**缺失值统计、取值范围、
// 分类取值——那些是 load_csv 的活。理由是成本：画像对目录下每个文件都要跑一遍，
// 而且每次会话都跑；真正要分析的通常只有其中一两个文件。让画像保持廉价，把昂贵的
// 细节留给模型按需去取，这与 ch10 「grep 定位、read_file 看细节」是同一种分层。
// 为了让画像足够快，推断类型时只读前 PROFILE_SAMPLE_ROWS 行做抽样。

import { readFile, readdir, stat } from "node:fs/promises";
import * as path from "node:path";
import type { Extension } from "../../../kernel/extensions.js";
import { buildDataset, parseCsv } from "../data-tools/csv.js";
import { dataRoot, toDisplayPath, OUTPUT_DIR_NAME } from "../workspace.js";

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".trace", OUTPUT_DIR_NAME]);
const MAX_DEPTH = 2; // 数据目录一般很扁，铺两层足够
const MAX_FILES = 12; // 画像里最多列这么多个数据文件
const MAX_PROFILE_BYTES = 4 * 1024 * 1024; // 超过就只报文件大小，不解析
const PROFILE_SAMPLE_ROWS = 300; // 类型推断的抽样行数

interface FileProfile {
  display: string;
  bytes: number;
  /** 解析失败或文件过大时为 null */
  summary: string | null;
  note?: string;
}

/** 递归找 .csv 文件（有界：深度、数量都设上限） */
async function findCsvFiles(root: string): Promise<string[]> {
  const found: string[] = [];
  async function recur(dir: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH || found.length >= MAX_FILES) return;
    let items;
    try {
      items = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // 读不了就跳过，不因为一处失败中断整次扫描
    }
    for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_FILES) return;
      if (item.isDirectory()) {
        if (SKIP_DIRS.has(item.name) || item.name.startsWith(".")) continue;
        await recur(path.join(dir, item.name), depth + 1);
      } else if (item.isFile() && /\.csv$/i.test(item.name)) {
        found.push(path.join(dir, item.name));
      }
    }
  }
  await recur(root, 1);
  return found;
}

/** 只读前若干行做类型推断：整表读进来再抽样就失去意义了，大文件上这一步是省时间的关键 */
function sampleText(text: string): string {
  let cut = 0;
  for (let i = 0; i < PROFILE_SAMPLE_ROWS + 1; i++) {
    const next = text.indexOf("\n", cut);
    if (next === -1) return text;
    cut = next + 1;
  }
  return text.slice(0, cut);
}

async function profileFile(abs: string): Promise<FileProfile> {
  const display = toDisplayPath(abs);
  const info = await stat(abs);
  if (info.size > MAX_PROFILE_BYTES) {
    return { display, bytes: info.size, summary: null, note: "文件较大，未做画像；请用 run_analysis 在沙箱里流式处理" };
  }
  try {
    const text = await readFile(abs, "utf-8");
    const table = parseCsv(sampleText(text));
    const ds = buildDataset(path.basename(abs).replace(/\.[^.]+$/, ""), display, table);
    if (ds.header.length === 0) return { display, bytes: info.size, summary: null, note: "空文件或无表头" };
    // 整表的真实行数按换行数估：抽样只解析了前几百行，不能拿它当总行数报给模型
    const totalLines = text.split("\n").filter((l) => l.trim() !== "").length - 1;
    const cols = ds.columns.map((c) => `${c.name}:${c.kind}`).join(", ");
    return { display, bytes: info.size, summary: `约 ${Math.max(0, totalLines)} 行 × ${ds.header.length} 列 —— ${cols}` };
  } catch (err) {
    return { display, bytes: info.size, summary: null, note: `解析失败：${err instanceof Error ? err.message : String(err)}` };
  }
}

/** 生成画像文本。没有数据文件时也如实说明——比默默什么都不注入要好，
 *  模型看到「这里没有 CSV」就知道该先问用户要数据，而不是凭空瞎猜 */
async function buildProfileText(): Promise<string> {
  const root = dataRoot();
  const files = await findCsvFiles(root);
  const lines: string[] = [
    "## 数据集画像（会话开始时自动扫描）",
    `数据目录：${root === process.cwd() ? "当前工作目录" : root}（沙箱只读范围）。`,
    "",
  ];
  if (files.length === 0) {
    lines.push("当前数据目录下没有找到 .csv 文件。如果用户提到了数据文件，先用 list_files 确认它在哪里。");
    return lines.join("\n");
  }
  const profiles = await Promise.all(files.map(profileFile));
  lines.push(`共发现 ${profiles.length} 个 CSV 文件${profiles.length >= MAX_FILES ? "（已达展示上限）" : ""}：`, "");
  for (const p of profiles) {
    lines.push(p.summary !== null ? `- \`${p.display}\`：${p.summary}` : `- \`${p.display}\`：${p.bytes} 字节（${p.note}）`);
  }
  lines.push(
    "",
    "以上只是概览。要拿到完整 schema（缺失值、取值范围、分类取值）请用 load_csv；",
    "要做超出标准聚合的计算请用 run_analysis。",
  );
  return lines.join("\n");
}

async function injectProfile(): Promise<string> {
  const textBlock = await buildProfileText();
  console.log("\x1b[90m  ▤ 已注入数据集画像（数据目录下的 CSV 清单与列类型），/data 可重新查看\x1b[0m");
  return textBlock;
}

// ---------- 扩展入口 ----------

const datasetProfile: Extension = {
  name: "dataset-profile",
  register(api) {
    api.registerHook("session_start", injectProfile);
    api.registerCommand("data", buildProfileText, "重新扫描数据目录并显示数据集画像");
  },
};

export default datasetProfile;
