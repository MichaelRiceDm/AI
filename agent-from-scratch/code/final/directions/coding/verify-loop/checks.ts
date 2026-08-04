// directions/coding/verify-loop/checks.ts —— 「跑项目校验」的核心逻辑（第 10 章 · 方向一新增）
//
// 这个文件只干一件纯粹的活：读当前项目 package.json 里的 scripts，挑出 typecheck / test /
// lint 这几条跑一遍，把「成败 + 失败摘要」结构化地返回。它不碰任何 hook、不认识扩展 API，
// 也不知道自己会被「工具」还是「hook」调用——把这套逻辑从 index.ts 里拆出来，正是为了让
// 验证循环的两条路（路 A 工具 / 路 B hook，见 index.ts）复用同一份实现，谁调用它都行。

import { exec } from "node:child_process";
import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** 我们关心的校验脚本名，按这个顺序跑。项目 package.json 里存在哪个就跑哪个，缺的跳过 */
export const CHECK_NAMES = ["typecheck", "test", "lint"] as const;

const CHECK_TIMEOUT_MS = 120_000; // 单条校验超时：跑 tsc / 测试可能比普通命令慢，给足 2 分钟
const SUMMARY_TAIL_LINES = 30; // 失败摘要只保留输出尾部这么多行——报错的关键信息通常在最后

export interface CheckOutcome {
  /** 校验名（typecheck / test / lint） */
  name: string;
  /** package.json 里这条 scripts 的实际命令，如 "tsc --noEmit" */
  script: string;
  ok: boolean;
  /** 成功时一句话；失败时是输出尾部的摘要，给模型看的「哪里红了」 */
  summary: string;
}

export interface ChecksReport {
  /** 实际跑了的校验 */
  ran: CheckOutcome[];
  /** package.json 里没有、因而跳过的校验名 */
  missing: string[];
  /** 是否所有跑过的校验都通过（一条没跑也算 true——没红灯就是没红灯） */
  allOk: boolean;
  /** 当前目录压根没有 package.json 或读不出 scripts */
  noPackageJson: boolean;
}

/** 快照根目录下的 node_modules/.bin：本文件在 directions/coding/verify-loop/ 下，向上三级即根。
 *  把它显式塞进子进程 PATH，保证不管 Agent 是怎么被启动的（npm 脚本 / 直接 tsx），
 *  项目 scripts 里的 tsc、tsx 这类本地依赖都能被解析到——这是让 demo 稳定复现的关键一步 */
const SNAPSHOT_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../node_modules/.bin");

/** 读 cwd 下 package.json 的 scripts 字段，读不到就返回空对象（不抛异常） */
async function readScripts(cwd: string): Promise<Record<string, string> | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(cwd, "package.json"), "utf-8");
  } catch {
    return null; // 没有 package.json
  }
  try {
    const pkg = JSON.parse(raw) as { scripts?: Record<string, string> };
    return pkg.scripts ?? {};
  } catch {
    return {}; // package.json 坏了：当作没有可跑的脚本
  }
}

/** 跑一条命令，返回退出码与合并输出。命令失败（非零退出/超时）不抛异常——
 *  「校验没过」是有用的反馈，不是程序错误，语义上与 kernel/tools.ts 的 run_command 一致 */
function execCommand(command: string, cwd: string): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const env = { ...process.env, PATH: `${SNAPSHOT_BIN}${path.delimiter}${process.env.PATH ?? ""}` };
    exec(command, { cwd, env, timeout: CHECK_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const output = [stdout, stderr].filter((s) => s.trim() !== "").join("\n");
      const code = err && typeof err.code === "number" ? err.code : err ? 1 : 0;
      resolve({ code, output });
    });
  });
}

/** 取输出尾部若干非空行作为失败摘要：既让模型看到关键报错，又不至于把整份日志灌进上下文 */
function tailSummary(output: string): string {
  const lines = output.split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) return "（命令无输出）";
  const tail = lines.slice(-SUMMARY_TAIL_LINES);
  return tail.join("\n");
}

/**
 * 跑项目校验。only 传入时只跑名单内且存在的脚本；不传则跑 CHECK_NAMES 里所有存在的。
 * 这就是「路 A 工具」与「路 B hook」共用的那一个函数——搜索/验证逻辑收敛在这里，
 * 上层只管「什么时候调它、拿到结果怎么办」。
 */
export async function runProjectChecks(cwd: string = process.cwd(), only?: string[]): Promise<ChecksReport> {
  const scripts = await readScripts(cwd);
  if (scripts === null) return { ran: [], missing: [...CHECK_NAMES], allOk: true, noPackageJson: true };

  const wanted = only && only.length > 0 ? only : [...CHECK_NAMES];
  const ran: CheckOutcome[] = [];
  const missing: string[] = [];

  for (const name of wanted) {
    const script = scripts[name];
    if (!script) {
      missing.push(name);
      continue;
    }
    const { code, output } = await execCommand(script, cwd);
    ran.push({
      name,
      script,
      ok: code === 0,
      summary: code === 0 ? "通过" : tailSummary(output),
    });
  }

  return { ran, missing, allOk: ran.every((r) => r.ok), noPackageJson: false };
}

/** 把校验结果渲染成给模型看的文本。工具返回值和 hook 注入的消息都用它，保证两条路
 *  给模型看到的「校验长什么样」完全一致 */
export function formatChecksReport(report: ChecksReport): string {
  if (report.noPackageJson) {
    return "当前目录没有 package.json，跳过校验（这个项目可能不是 Node 项目，或校验方式需要你手动指定）。";
  }
  if (report.ran.length === 0) {
    return `package.json 里没有找到 ${CHECK_NAMES.join(" / ")} 中的任何一个脚本，无法自动校验。缺少的脚本：${report.missing.join("、")}。`;
  }
  const lines: string[] = [];
  for (const r of report.ran) {
    if (r.ok) {
      lines.push(`✓ ${r.name}（${r.script}）通过`);
    } else {
      lines.push(`✗ ${r.name}（${r.script}）未通过：`);
      lines.push(indent(r.summary));
    }
  }
  if (report.missing.length > 0) lines.push(`（跳过：package.json 里没有 ${report.missing.join("、")} 脚本）`);
  lines.push("", report.allOk ? "结论：全部校验通过（绿灯）。" : "结论：存在未通过的校验（红灯），请修复后再继续。");
  return lines.join("\n");
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n");
}
