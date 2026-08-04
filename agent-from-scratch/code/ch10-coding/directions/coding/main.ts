// directions/coding/main.ts —— 方向一（代码编程专精）专用入口（第 10 章新增）
//
// 这是「把冻结的 v1.0 通用基座，组装成一个特定方向产品」的入口样本。它和根目录 main.ts
// （通用 REPL 入口，逐字节未改）是并列关系：内核四文件、七个既有扩展全都原样复用，本入口
// 只做两件产品化的事——
//   1. 换一份 system prompt（buildCodingSystemPrompt，在通用基座上叠加「检索优先/改完自查」）；
//   2. 换一组扩展装配：在基座扩展之上加载 directions/coding 的三个方向扩展
//      （code-search / verify-loop / project-context），并给权限层换一份对代码检索工具更友好
//      的规则表。
//
// 有意**不加载 mcp 扩展**：mcp 需要真的 npx 拉起一个 filesystem server 子进程握手，对一个
// 聚焦「在本地项目里写代码」的方向而言只是启动负担，没有它并不缺任何编程能力——这与
// evals/runner/harness.ts 出于「又快又稳」不加载 mcp 是同一类取舍。想要 MCP 能力时，
// 用根目录的通用入口 `npm start` 即可。

import * as readline from "node:readline/promises";
import { Agent } from "../../kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "../../kernel/extensions.js";
import { createProvider } from "../../kernel/llm.js";
import type { LLMProvider } from "../../kernel/llm.js";
import { toolDefs } from "../../kernel/tools.js";
import trace, { writeTraceFile } from "../../extensions/trace/index.js";
import fileTools from "../../extensions/file-tools/index.js";
import memory from "../../extensions/memory/index.js";
import context from "../../extensions/context/index.js";
import { createCliConfirm, createPermissionsExtension, defaultPolicy, type PolicyRule } from "../../extensions/permissions/index.js";
import { createSubagentExtension } from "../../extensions/subagent/index.js";
import codeSearch from "./code-search/index.js";
import { createVerifyLoopExtension, type VerifyMode } from "./verify-loop/index.js";
import projectContext from "./project-context/index.js";
import { buildCodingSystemPrompt } from "./prompt.js";

/** 方向专用的权限规则：在通用 defaultPolicy 之前，为三个方向工具补几条规则。
 *  grep/glob 是纯只读检索，直接放行；run_checks 只跑项目 package.json 里**自己声明**的
 *  校验脚本（typecheck/test/lint），是编程 Agent 的日常动作，也放行——注意这里的信任
 *  假设：run_checks 会执行项目 scripts 里写着的任意命令，因此它「安全」的前提是「你信任
 *  当前项目的 package.json」。规则表放在 defaultPolicy 前面，其余工具仍走原有的确认/拦截逻辑 */
const codingPolicy: PolicyRule[] = [
  { verdict: "allow", tools: ["grep", "glob"], reason: "代码检索工具，纯只读，直接放行" },
  { verdict: "allow", tools: ["run_checks"], reason: "只运行项目自己声明的校验脚本，编程 Agent 的日常自查动作，直接放行" },
  ...defaultPolicy,
];

/** 验证循环走哪条路：环境变量 VERIFY_MODE = tool | hook | both，默认 tool。
 *  正文对比讲两条路时，用它一键切换（见 verify-loop/index.ts） */
function readVerifyMode(): VerifyMode {
  const m = process.env.VERIFY_MODE;
  return m === "hook" || m === "both" ? m : "tool";
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const system = buildCodingSystemPrompt();
  let provider: LLMProvider;
  let modelDesc: string;
  try {
    provider = createProvider();
    modelDesc = `${provider.name} / ${provider.model}`;
  } catch (err) {
    // 未配置 API key：打印中文配置引导后退出，不甩堆栈
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    rl.close();
    return;
  }

  const verifyMode = readVerifyMode();
  let loaded: string[];
  try {
    const permissions = createPermissionsExtension({ policy: codingPolicy, confirm: createCliConfirm(rl) });
    const subagent = createSubagentExtension({ provider, system });
    const verifyLoop = createVerifyLoopExtension({ mode: verifyMode });
    // trace 仍排第一位（它的 before_tool 要先于 permissions 记账，理由见 extensions/trace）；
    // 三个方向扩展排在基座扩展之后加载
    loaded = await loadExtensions([
      trace,
      fileTools,
      memory,
      context,
      permissions,
      subagent,
      codeSearch,
      verifyLoop,
      projectContext,
    ]);

    registerCommand(
      "help",
      () => {
        const tools = toolDefs().map((d) => `  ${d.name} —— ${d.description.split("。")[0]}`);
        const cmds = listCommands().map((c) => `  /${c.name} —— ${c.description}`);
        return [`已注册工具（${tools.length} 个）：`, ...tools, "", `已注册命令（${cmds.length} 个）：`, ...cmds].join("\n");
      },
      "列出已注册的工具与命令",
    );
  } catch (err) {
    console.error(`启动失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    rl.close();
    return;
  }

  const agent = new Agent(provider, system);

  console.log(`miniharness v1.0 · coding —— 代码编程专精方向（模型：${modelDesc}）`);
  console.log(
    `已加载扩展：${loaded.join("、")}。验证循环模式：${verifyMode}（VERIFY_MODE 可切换 tool/hook/both）。\n` +
      `输入你的编程任务，/help 查看工具与命令，/init 生成 CODING.md，/trace 查看执行轨迹，exit / quit 退出。\n`,
  );

  for (;;) {
    let line: string;
    try {
      line = await rl.question("你 > ");
    } catch {
      break; // 输入流被关闭（Ctrl+C / Ctrl+D）
    }
    const input = line.trim();
    if (input === "") continue;
    if (input === "exit" || input === "quit") break;

    if (input.startsWith("/")) {
      const space = input.indexOf(" ");
      const name = space === -1 ? input.slice(1) : input.slice(1, space);
      const args = space === -1 ? "" : input.slice(space + 1).trim();
      const out = await runCommand(name, args);
      if (out !== "") console.log(`\n${out}\n`);
      continue;
    }

    try {
      const answer = await agent.run(input);
      console.log(`\n${answer}\n`);
    } catch (err) {
      console.error(`\n[出错了] ${err instanceof Error ? err.message : String(err)}\n`);
    }
  }

  // 退出前落盘执行轨迹（写盘失败只警告、不影响退出）——与通用入口同款收尾
  try {
    const traceFile = await writeTraceFile();
    console.log(`\x1b[90m  ✎ 本次会话的执行轨迹已写入 ${traceFile}（/trace 可在终端查看摘要）\x1b[0m`);
  } catch (err) {
    console.error(`[trace] 写入执行轨迹文件失败（已忽略）：${err instanceof Error ? err.message : String(err)}`);
  }
  rl.close();
}

void main();
