// main.ts —— REPL 入口：加载扩展，把 Agent 接到终端上
//
// 本章起快照重组为 kernel/ + extensions/，入口挪到根级。入口仍然刻意保持「薄」：
// 加载扩展 → 读一行输入 →（/ 开头交给命令表，其余交给 Agent）→ 打印结果。
// 对话与工具的全部逻辑都在 kernel/ 里，入口只做接线。

import * as readline from "node:readline/promises";
import { Agent } from "./kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "./kernel/extensions.js";
import { createProvider } from "./kernel/llm.js";
import { toolDefs } from "./kernel/tools.js";
import fileTools from "./extensions/file-tools/index.js";

// 极简 system prompt：只交代身份与工具使用习惯。
// 别急着往里堆规则——第 04 章会专门研究 system prompt 的调教并重写它。
const SYSTEM_PROMPT = [
  "你是 miniharness，一个运行在用户终端里的编程助手。",
  "你可以使用工具查看、修改用户当前目录下的文件，或执行命令。",
  "回答与文件相关的问题前，先用工具收集必要信息，不要凭空猜测文件内容。",
  "修改文件前先读取原内容，确认要改的位置。",
  "用中文回答，保持简洁。",
].join("\n");

async function main(): Promise<void> {
  // 想给 miniharness 添能力？写一个扩展、加进这个数组，内核一行不用动——这就是本章的全部要点。
  // 后续章节的 memory / context / permissions… 都会排进这份清单。
  // 注册失败（扩展初始化出错、工具/命令重名…）是启动期配置错误：启动即失败，
  // 但只打印 message、不甩堆栈吓人——与下面缺 API key 的处理同一姿势
  let loaded: string[];
  try {
    loaded = await loadExtensions([fileTools]);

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
    return;
  }

  // 未配置 API key 时 createProvider 会抛出中文配置引导：打印后退出，不甩堆栈吓人
  let agent: Agent;
  let modelDesc: string;
  try {
    const provider = createProvider();
    modelDesc = `${provider.name} / ${provider.model}`;
    agent = new Agent(provider, SYSTEM_PROMPT);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  console.log(`miniharness v0.2 —— 工具系统与扩展机制（模型：${modelDesc}）`);
  console.log(`已加载扩展：${loaded.join("、")}。输入你的问题，/help 查看工具与命令，exit / quit 退出。\n`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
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
