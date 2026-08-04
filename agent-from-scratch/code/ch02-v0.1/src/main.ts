// main.ts —— REPL 入口：把 Agent 接到终端上
//
// 这一层刻意保持「薄」：读一行输入 → 交给 Agent → 打印结果。
// 对话与工具的全部逻辑都在 agent.ts / tools.ts 里，入口只做接线。

import * as readline from "node:readline/promises";
import { Agent } from "./agent.js";
import { createProvider } from "./llm.js";

// 极简 system prompt：只交代身份与工具使用习惯。
// 别急着往里堆规则——第 04 章会专门研究 system prompt 的调教并重写它。
const SYSTEM_PROMPT = [
  "你是 miniharness，一个运行在用户终端里的编程助手。",
  "你可以使用工具查看用户当前目录下的文件、执行命令。",
  "回答与文件相关的问题前，先用工具收集必要信息，不要凭空猜测文件内容。",
  "用中文回答，保持简洁。",
].join("\n");

async function main(): Promise<void> {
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

  console.log(`miniharness v0.1 —— 最小 Agent Loop（模型：${modelDesc}）`);
  console.log("输入你的问题，exit / quit 退出。\n");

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
