// main.ts —— REPL 入口：加载扩展，把 Agent 接到终端上
//
// 入口仍然刻意保持「薄」：加载扩展 → 读一行输入 →（/ 开头交给命令表，其余交给 Agent）
// → 打印结果。对话与工具的全部逻辑在 kernel/ 里、行为调教在 prompts.ts 里，入口只做接线。
// 本章新增的 subagent 扩展需要一个 LLMProvider 才能派生子 Agent，所以 provider 的
// 创建提到了 loadExtensions 之前——这是本章相对 v0.5 唯一的结构性改动（v0.5 当时
// 把 readline 接口提前是同一类原因：谁需要外部资源，谁的创建时机就得提前）。

import * as readline from "node:readline/promises";
import { Agent } from "./kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "./kernel/extensions.js";
import { createProvider } from "./kernel/llm.js";
import type { LLMProvider } from "./kernel/llm.js";
import { toolDefs } from "./kernel/tools.js";
import fileTools from "./extensions/file-tools/index.js";
import memory from "./extensions/memory/index.js";
import context from "./extensions/context/index.js";
import { createCliConfirm, createPermissionsExtension } from "./extensions/permissions/index.js";
import { createSubagentExtension } from "./extensions/subagent/index.js";
import { buildSystemPrompt } from "./prompts.js";

async function main(): Promise<void> {
  // permissions 的确认渠道要复用这一个 readline 实例，绝不能自己再开一个——
  // 同一个 stdin 上同时存在两个 readline 接口会互相抢行（见 extensions/permissions/
  // confirm.ts 头部注释），所以创建时机提到了扩展加载之前
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  // 未配置 API key 时 createProvider 会抛出中文配置引导：打印后退出，不甩堆栈吓人。
  // 本章把这一步挪到了 loadExtensions 之前——下面创建 subagent 扩展要用到这个 provider
  const system = buildSystemPrompt();
  let provider: LLMProvider;
  let modelDesc: string;
  try {
    provider = createProvider();
    modelDesc = `${provider.name} / ${provider.model}`;
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    rl.close();
    return;
  }

  // 想给 miniharness 添能力？写一个扩展、加进这个数组，内核一行不用动。
  // 本章的 subagent 是第五个照此长出来的能力（write_todos 待办工具 + dispatch_subagent
  // 子 Agent 编排），后续章节的 mcp / trace… 会继续排进这份清单。
  // 注册失败（扩展初始化出错、工具/命令重名…）是启动期配置错误：启动即失败，
  // 但只打印 message、不甩堆栈吓人——与上面缺 API key 的处理同一姿势
  let loaded: string[];
  try {
    const permissions = createPermissionsExtension({ confirm: createCliConfirm(rl) });
    const subagent = createSubagentExtension({ provider, system });
    loaded = await loadExtensions([fileTools, memory, context, permissions, subagent]);

    // /help 是 registerCommand 的最小演示。入口与扩展走的是同一个注册口：内核对谁都不特殊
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

  const agent: Agent = new Agent(provider, system);

  console.log(`miniharness v0.6 —— 规划与 Subagent（模型：${modelDesc}）`);
  console.log(
    `已加载扩展：${loaded.join("、")}。输入你的问题，/help 查看工具与命令，` +
      `/todos 查看待办列表，/permissions 查看权限规则，exit / quit 退出。\n`,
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

    // 以 / 开头的输入是 REPL 命令：Harness 本地处理，不经过模型、不产生 API 费用
    if (input.startsWith("/")) {
      const space = input.indexOf(" ");
      const name = space === -1 ? input.slice(1) : input.slice(1, space);
      const args = space === -1 ? "" : input.slice(space + 1).trim();
      const out = await runCommand(name, args);
      if (out !== "") console.log(`\n${out}\n`);
      continue;
    }

    // 单轮出错（网络抖动、API 限流、坏 JSON…）不退出进程：报错后继续对话
    try {
      const answer = await agent.run(input);
      console.log(`\n${answer}\n`);
    } catch (err) {
      // 教学代码的简化取舍：run() 抛错时，本轮用户消息已经推入历史、而对应的
      // assistant 回复没有产生。用户下一次提问后，历史里会出现连续两条 user 消息
      // ——主流端点会把相邻同角色消息合并处理，对话仍可继续，只是略欠严谨。
      // 更完善的做法（出错时回滚本轮消息）留到后续章节的错误处理主题。
      console.error(`\n[出错了] ${err instanceof Error ? err.message : String(err)}\n`);
    }
  }
  rl.close();
}

void main();
