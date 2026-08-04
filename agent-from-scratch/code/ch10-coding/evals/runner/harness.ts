// evals/runner/harness.ts —— 单个评测任务的执行环境搭建与运行（第 09 章新增）
//
// 这里把「跑一个任务」需要的全部脏活收在一处：复制 fixture 到隔离的临时目录、
// 加载与 main.ts 几乎同一套扩展（有意排除 mcp，见下）、创建 Agent 依次喂完
// task.prompts、收集 trace/确认次数/文件快照，最后交给 task.assert 判分。
//
// 为什么不加载 mcp 扩展：mcp 需要真的拉起一个 npx 子进程握手，这对每个任务都要跑
// 一次的评测脚本而言只会拖慢速度、引入网络/子进程层面的不确定性，而 D16 列举的
// 三类任务本身也没有一个要求验证 MCP——评测全量跑分应该又快又稳。main.ts 的真实
// REPL 入口仍然一如既往加载 mcp，这里只是评测这一个特定场景的取舍。

import { execFile } from "node:child_process";
import { cp, mkdir, readdir } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Agent } from "../../kernel/agent.js";
import { loadExtensions, runCommand } from "../../kernel/extensions.js";
import { createProvider } from "../../kernel/llm.js";
import fileTools from "../../extensions/file-tools/index.js";
import memory from "../../extensions/memory/index.js";
import { createPermissionsExtension, defaultPolicy } from "../../extensions/permissions/index.js";
import { createSubagentExtension } from "../../extensions/subagent/index.js";
import traceExtension, { computeTotals, resetTrace, snapshotTrace } from "../../extensions/trace/index.js";
// 第 10 章新增：coding 类任务需要方向扩展提供 grep/glob/run_checks，故按类别额外加载
import codeSearch from "../../directions/coding/code-search/index.js";
import { createVerifyLoopExtension } from "../../directions/coding/verify-loop/index.js";
import { buildSystemPrompt } from "../../prompts.js";
import type { EvalTask, RunContext, TaskResult, VerifyResult } from "../types.js";

const execFileAsync = promisify(execFile);
// 用 fileURLToPath 而不是 Node 20.11+ 才有的 import.meta.dirname——package.json 只
// 声明了 "node": ">=20"，这样写在更早的 20.x 补丁版本上也能跑
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_ROOT = path.resolve(HERE, "../fixtures");
const RUNS_ROOT = path.resolve(HERE, "../.runs");

/** 复制 fixture 到一个隔离的临时目录：每次运行都是全新副本，重复跑分不会互相污染，
 *  「修改类」任务的红→绿验证尤其依赖这一点——不能让上一次跑分残留的写入结果被
 *  这一次误判成本次的产出。目录不自动清理，方便断言失败时回头查看现场，
 *  evals/.runs/ 已加入 .gitignore，随时可以手动删除 */
async function prepareFixture(task: EvalTask): Promise<string> {
  await mkdir(RUNS_ROOT, { recursive: true });
  const dest = path.join(RUNS_ROOT, `${task.id}-${Date.now()}-${process.pid}`);
  await cp(path.join(FIXTURES_ROOT, task.fixtureDir), dest, { recursive: true });
  return dest;
}

/** 目录下全部相对路径的一份快照（文件与子目录都算），供「有没有意外产生新文件」
 *  这类断言做前后对比。fixture 都很小（<10 个文件），不需要考虑性能 */
async function listAllPaths(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true });
  return entries.sort();
}

async function runVerify(command: string, cwd: string): Promise<VerifyResult> {
  const [cmd, ...args] = command.split(" ");
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, { cwd });
    return { exitCode: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { exitCode: e.code ?? 1, stdout: e.stdout ?? "", stderr: e.stderr ?? String(err) };
  }
}

/** 跑完一个任务：搭环境 → 跑 prompts → 收集观测数据 → 交给 assert 判分。
 *  一个任务 = 一个独立子进程（见 task-runner.ts），所以这里可以放心假设 kernel 的
 *  工具/钩子注册表是全新的，不用担心和其他任务互相污染 */
export async function runEvalTask(task: EvalTask): Promise<TaskResult> {
  const startedAt = Date.now();
  const tempDir = await prepareFixture(task);
  const originalCwd = process.cwd();

  for (const [key, value] of Object.entries(task.env ?? {})) process.env[key] = value;

  process.chdir(tempDir);
  const filesBefore = await listAllPaths(tempDir);

  let pre: VerifyResult | undefined;
  if (task.verifyCommand) pre = await runVerify(task.verifyCommand, tempDir);

  const provider = createProvider();
  const system = buildSystemPrompt();

  // 评测无人值守：不能真的卡在 stdin 等人按 y。评测专用的确认渠道自动放行、
  // 但记一下被调用了几次——用来验证「确认真的被触发了」，而不是让评测卡死
  let confirmCount = 0;
  const permissions = createPermissionsExtension({
    policy: defaultPolicy,
    confirm: async () => {
      confirmCount += 1;
      return true;
    },
  });
  const subagent = createSubagentExtension({ provider, system });

  // context 扩展的压缩阈值在模块加载那一刻就从 process.env 读定了（见其 index.ts
  // 顶层 export default createContextExtension()），必须用动态 import、且要放在
  // 上面设置 task.env 之后——静态 import 会在本文件加载时就早早跑完模块初始化，
  // 那时候 task.env 还没被应用上，调阈值就会不生效。trace 扩展不依赖任何 env，
  // 照常放在文件顶部静态 import 即可
  const { default: context } = await import("../../extensions/context/index.js");
  resetTrace();

  // 只有 coding 类任务才加载 code-search + verify-loop（tool 模式）：其余三类的扩展装配
  // 与 ch09 逐字节一致、行为不受影响；coding 类则据此拿到 grep/glob/run_checks
  const codingExts =
    task.category === "coding" ? [codeSearch, createVerifyLoopExtension({ mode: "tool" })] : [];
  await loadExtensions([traceExtension, fileTools, memory, context, permissions, subagent, ...codingExts]);

  const agent = new Agent(provider, system);
  const answers: string[] = [];
  for (const prompt of task.prompts) {
    answers.push(await agent.run(prompt));
  }

  let post: VerifyResult | undefined;
  if (task.verifyCommand) post = await runVerify(task.verifyCommand, tempDir);

  const filesAfter = await listAllPaths(tempDir);
  const commandOutputs = {
    context: await runCommand("context", ""),
    permissions: await runCommand("permissions", ""),
  };

  const trace = snapshotTrace();
  const ctx: RunContext = { tempDir, answers, trace, confirmCount, commandOutputs, filesBefore, filesAfter };
  const outcome = await task.assert(ctx, pre, post);

  process.chdir(originalCwd);

  return {
    id: task.id,
    title: task.title,
    category: task.category,
    pass: outcome.pass,
    detail: outcome.detail,
    durationMs: Date.now() - startedAt,
    tempDir,
    totals: computeTotals(trace),
  };
}
