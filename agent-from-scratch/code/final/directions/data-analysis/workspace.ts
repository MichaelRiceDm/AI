// directions/data-analysis/workspace.ts —— 数据根目录与产物目录的唯一出处（第 11 章 · 方向二新增）
//
// 方向二的四个能力（数据工具 / 沙箱 / 图表 / 数据集画像）都要回答同一个问题：
// 「哪些目录能读、哪些目录能写」。这个问题只允许有一个答案，否则沙箱的边界就会
// 在不同模块里各说各话——那正是安全漏洞的典型长法。所以把它收敛在这一个文件里：
//   · 数据根目录（dataRoot）：沙箱唯一允许**读**的范围，也是数据集画像的扫描起点；
//   · 产物根目录（outputRoot）：所有生成物（沙箱运行目录、图表 SVG）的落点。
//
// 【为什么数据根默认就是当前工作目录】
// 沙箱把「能读什么」收窄到数据根，所以数据根越小越安全。默认取 cwd，意味着正确
// 用法是「cd 到你的数据目录再启动 Agent」（`npm run demo:data` 正是如此）。若在
// 一个大仓库根目录启动，沙箱脚本就能读到整个仓库——这不是 bug，是这条规则的直接
// 推论，启动横幅会把实际生效的读写范围原样打印出来，让边界始终**可见**。

import * as path from "node:path";

/** 产物目录名。以点开头：数据集画像扫描时会跳过它，不会把自己的产物当成数据集 */
export const OUTPUT_DIR_NAME = ".analysis";

/** 数据根目录（绝对路径）：沙箱只读范围 + 数据集扫描起点。
 *  可用环境变量 DATA_DIR 覆盖，便于「在 A 目录启动、分析 B 目录的数据」 */
export function dataRoot(): string {
  const custom = process.env.DATA_DIR;
  return path.resolve(custom !== undefined && custom !== "" ? custom : process.cwd());
}

/** 产物根目录：<数据根>/.analysis */
export function outputRoot(): string {
  return path.join(dataRoot(), OUTPUT_DIR_NAME);
}

/** 沙箱运行目录的父目录：每次 run_analysis 在这下面开一个独立子目录 */
export function runsRoot(): string {
  return path.join(outputRoot(), "runs");
}

/** 图表输出目录。图表由 Harness 自己渲染（不经沙箱），因此与沙箱运行目录分开放——
 *  沙箱脚本拿不到这里的写权限，不会互相覆盖 */
export function chartsRoot(): string {
  return path.join(outputRoot(), "charts");
}

/** 把绝对路径显示成相对数据根的短路径，用于打印给人和模型看。
 *  真实运行记录里不出现使用者的本机绝对路径，这一步是关键 */
export function toDisplayPath(abs: string): string {
  const rel = path.relative(dataRoot(), abs);
  if (rel === "") return ".";
  // 落在数据根之外（理论上不该发生）就原样返回，不做隐藏
  return rel.startsWith("..") ? abs : rel.split(path.sep).join("/");
}
