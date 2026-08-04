// evals/run.ts —— 评测跑分器 CLI（第 09 章新增）
//
// 用法：
//   npm run eval                    跑全部任务
//   npm run eval -- <task-id>       只跑一个任务
//   npm run eval -- --verbose       透传子进程的完整终端输出（调试用）
//
// 每个任务在一个独立子进程里跑（见 runner/task-runner.ts 头部注释说明原因），本文件
// 只负责：依次拉起子进程 → 解析结果 → 打印每个任务的通过/失败 → 汇总成功率、
// 累计轮数与 token 消耗、给出一个粗略的费用预估（D16）。

import { spawn } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_TASKS } from "./tasks/index.js";
import type { TaskResult } from "./types.js";
import { RESULT_MARKER } from "./runner/protocol.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(HERE, "..");
const RUNNER_SCRIPT = path.resolve(HERE, "runner/task-runner.ts");

/** 粗略费用预估：仅供量级参考，不含 prompt cache 折扣，精确计费以模型官方定价页面
 *  为准。只收录课程标准模型（DeepSeek）与课程默认示例模型（claude-sonnet-5，价格
 *  同 ch08 README 已引用的数字），未知模型不瞎猜，只展示原始 token 数 */
const PRICING: Record<string, { inputPerM: number; outputPerM: number }> = {
  "deepseek-chat": { inputPerM: 0.27, outputPerM: 1.1 },
  "claude-sonnet-5": { inputPerM: 3, outputPerM: 15 },
};

function runOneTask(taskId: string, verbose: boolean): Promise<TaskResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", RUNNER_SCRIPT, taskId], {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
      cwd: PROJECT_ROOT,
    });
    let out = "";
    child.stdout.on("data", (d: Buffer) => {
      out += d.toString();
      if (verbose) process.stdout.write(d);
    });
    child.stderr.on("data", (d: Buffer) => {
      if (verbose) process.stderr.write(d);
    });
    child.on("close", () => {
      const line = out
        .split("\n")
        .reverse()
        .find((l) => l.startsWith(RESULT_MARKER));
      if (!line) {
        reject(new Error(`任务 ${taskId} 未产出可解析的结果（加 --verbose 可看子进程完整输出排查原因）`));
        return;
      }
      resolve(JSON.parse(line.slice(RESULT_MARKER.length)) as TaskResult);
    });
    child.on("error", reject);
  });
}

function estimateCost(model: string | undefined, inputTokens: number, outputTokens: number): string {
  if (!model || !PRICING[model]) {
    return "未知模型定价，仅展示 token 消耗；请对照模型官方定价页面自行换算费用";
  }
  const p = PRICING[model];
  const usd = (inputTokens / 1e6) * p.inputPerM + (outputTokens / 1e6) * p.outputPerM;
  return `约 $${usd.toFixed(4)} 美元（按 ${model} 官方单价的粗略估算，未计入 prompt cache 折扣）`;
}

function printResult(r: TaskResult): void {
  const mark = r.pass ? "\x1b[32m✓ PASS\x1b[0m" : "\x1b[31m✗ FAIL\x1b[0m";
  console.log(`${mark} [${r.category}] ${r.id} —— ${r.title}`);
  console.log(`      ${r.detail}`);
  console.log(
    `      轮数 ${r.totals.turnCount}，工具调用 ${r.totals.toolCallCount}（失败 ${r.totals.toolFailureCount}），` +
      `token input=${r.totals.inputTokens} output=${r.totals.outputTokens}，耗时 ${(r.durationMs / 1000).toFixed(1)}s`,
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const verbose = args.includes("--verbose");
  const taskArg = args.find((a) => !a.startsWith("--"));
  const runningAll = taskArg === undefined;
  const targets = runningAll ? ALL_TASKS : ALL_TASKS.filter((t) => t.id === taskArg);

  if (targets.length === 0) {
    console.error(`未知任务 id："${taskArg}"。可用任务：\n${ALL_TASKS.map((t) => `  ${t.id}`).join("\n")}`);
    process.exitCode = 1;
    return;
  }

  console.log(
    `miniharness evals —— 共 ${targets.length} 个任务，模型：${process.env.LLM_MODEL ?? "（未设置 LLM_MODEL，请检查环境变量）"}\n`,
  );

  const results: TaskResult[] = [];
  for (const task of targets) {
    try {
      const result = await runOneTask(task.id, verbose);
      printResult(result);
      results.push(result);
    } catch (err) {
      console.log(`\x1b[31m✗ FAIL\x1b[0m [${task.category}] ${task.id} —— ${task.title}`);
      console.log(`      ${err instanceof Error ? err.message : String(err)}`);
      results.push({
        id: task.id, title: task.title, category: task.category, pass: false,
        detail: String(err), durationMs: 0, tempDir: "",
        totals: { turnCount: 0, toolCallCount: 0, toolFailureCount: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
      });
    }
    console.log("");
  }

  const passCount = results.filter((r) => r.pass).length;
  const rate = (passCount / results.length) * 100;
  const inputTokens = results.reduce((s, r) => s + r.totals.inputTokens, 0);
  const outputTokens = results.reduce((s, r) => s + r.totals.outputTokens, 0);
  const totalTurns = results.reduce((s, r) => s + r.totals.turnCount, 0);

  console.log("—".repeat(60));
  console.log(`成功率：${passCount}/${results.length}（${rate.toFixed(1)}%）`);
  console.log(`累计轮数：${totalTurns}；累计 token：input=${inputTokens} output=${outputTokens}`);
  console.log(`费用预估：${estimateCost(process.env.LLM_MODEL, inputTokens, outputTokens)}`);

  if (runningAll) {
    console.log(
      rate >= 80
        ? "\x1b[32m达标：成功率 ≥ 80%，满足 v1.0 发布线（D16）\x1b[0m"
        : "\x1b[31m未达标：成功率 < 80%，尚不满足 v1.0 发布线（D16），需要迭代 fixture/任务指令/断言逻辑\x1b[0m",
    );
  }
}

void main();
