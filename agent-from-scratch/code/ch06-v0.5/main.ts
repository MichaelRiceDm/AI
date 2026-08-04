// main.ts —— REPL 入口：加载扩展，把 Agent 接到终端上
//
// 入口仍然刻意保持「薄」：加载扩展 → 读一行输入 →（/ 开头交给命令表，其余交给 Agent）
// → 打印结果。对话与工具的全部逻辑在 kernel/ 里、行为调教在 prompts.ts 里，入口只做接线。
// 本章新增的 permissions 扩展同样只是「加进数组」——这正是内核冻结后所有能力的共同长相；
// 唯一的额外接线是它需要一个确认渠道（见下方 createCliConfirm(rl)），所以 readline
// 接口的创建挪到了 loadExtensions 之前——这是本章相对 v0.4 唯一的结构性改动。

import * as readline from "node:readline/promises";
import { Agent } from "./kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "./kernel/extensions.js";
import { createProvider } from "./kernel/llm.js";
import { toolDefs } from "./kernel/tools.js";
import fileTools from "./extensions/file-tools/index.js";
import memory from "./extensions/memory/index.js";
import context from "./extensions/context/index.js";
import { createCliConfirm, createPermissionsExtension } from "./extensions/permissions/index.js";
import { buildSystemPrompt } from "./prompts.js";

async function main(): Promise<void> {
  // permissions 的确认渠道要复用这一个 readline 实例，绝不能自己再开一个——
  // 同一个 stdin 上同时存在两个 readline 接口会互相抢行（见 extensions/permissions/
  // confirm.ts 头部注释），所以创建时机提到了扩展加载之前
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  // 想给 miniharness 添能力？写一个扩展、加进这个数组，内核一行不用动。
  // 本章的 permissions 是第四个照此长出来的能力（allowlist/denylist 规则表 + 人工
  // 确认 + 提示注入防护），后续章节的 subagent / mcp / trace… 会继续排进这份清单。
  // 注册失败（扩展初始化出错、工具/命令重名…）是启动期配置错误：启动即失败，
  // 但只打印 message、不甩堆栈吓人——与下面缺 API key 的处理同一姿势
  let loaded: string[];
  try {
    const permissions = createPermissionsExtension({ confirm: createCliConfirm(rl) });
    loaded = await loadExtensions([fileTools, memory, context, permissions]);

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

  // 未配置 API key 时 createProvider 会抛出中文配置引导：打印后退出，不甩堆栈吓人
  let agent: Agent;
  let modelDesc: string;
  try {
    const provider = createProvider();
    modelDesc = `${provider.name} / ${provider.model}`;
    agent = new Agent(provider, buildSystemPrompt());
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    rl.close();
    return;
  }

  console.log(`miniharness v0.5 —— 权限与安全（模型：${modelDesc}）`);
  console.log(`已加载扩展：${loaded.join("、")}。输入你的问题，/help 查看工具与命令，/permissions 查看权限规则，exit / quit 退出。\n`);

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
