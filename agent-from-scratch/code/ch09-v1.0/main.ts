// main.ts —— REPL 入口：加载扩展，把 Agent 接到终端上
//
// 入口仍然刻意保持「薄」：加载扩展 → 读一行输入 →（/ 开头交给命令表，其余交给 Agent）
// → 打印结果。对话与工具的全部逻辑在 kernel/ 里、行为调教在 prompts.ts 里，入口只做接线。
// 本章相对 v0.7 的结构性改动只有两处，都很小：
//   1. 新增 trace 扩展，且刻意排在扩展数组第一位——它的 before_tool 钩子要赶在
//      permissions 之前跑到，才能不管调用最终放行还是被拦截都记录到「这次调用发生过」
//      （原因见 extensions/trace/index.ts 头部注释）；
//   2. REPL 主循环结束、关闭 MCP 连接之后，多一步把本次会话的执行轨迹写成 JSON 文件——
//      与 closeAllMcpConnections() 同一个「退出前收尾」的位置，是同一类工程习惯。

import * as path from "node:path";
import * as readline from "node:readline/promises";
import { Agent } from "./kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "./kernel/extensions.js";
import { createProvider } from "./kernel/llm.js";
import type { LLMProvider } from "./kernel/llm.js";
import { toolDefs } from "./kernel/tools.js";
import trace, { writeTraceFile } from "./extensions/trace/index.js";
import fileTools from "./extensions/file-tools/index.js";
import memory from "./extensions/memory/index.js";
import context from "./extensions/context/index.js";
import { createCliConfirm, createPermissionsExtension } from "./extensions/permissions/index.js";
import { createSubagentExtension } from "./extensions/subagent/index.js";
import { closeAllMcpConnections, createMcpExtension } from "./extensions/mcp/index.js";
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
  // 至此六个扩展全部到齐：memory（ch04）、context（ch05）、permissions（ch06）、
  // subagent（ch07）、mcp（ch08）、trace（ch09，本章新增，也是这个数组里唯一一个
  // 排在其他扩展之前的——原因见 extensions/trace/index.ts 头部注释）。mcp 与其余
  // 五个的区别在于它注册的工具不是编译期写死的，而是运行时连上 MCP server 后才现取
  // 的一份清单（见 extensions/mcp/index.ts）。
  // 注册失败（扩展初始化出错、工具/命令重名、MCP server 连不上…）是启动期配置错误：
  // 启动即失败，但只打印 message、不甩堆栈吓人——与上面缺 API key 的处理同一姿势
  let loaded: string[];
  try {
    const permissions = createPermissionsExtension({ confirm: createCliConfirm(rl) });
    const subagent = createSubagentExtension({ provider, system });
    // mcp 扩展本章只接一个 server：官方 filesystem 参考实现，通过 npx 拉起（本地已由
    // devDependency 预装，无需联网），只允许它访问项目内 mcp-sandbox/ 这一个安全的示例
    // 目录——用绝对路径传给子进程，不依赖「npm start 一定是在项目根目录下执行」的假设
    const mcp = createMcpExtension({
      servers: [
        {
          name: "filesystem",
          command: "npx",
          args: ["mcp-server-filesystem", path.resolve(process.cwd(), "mcp-sandbox")],
        },
      ],
    });
    loaded = await loadExtensions([trace, fileTools, memory, context, permissions, subagent, mcp]);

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
    // mcp 扩展注册失败时会自行关闭已建立的连接（见 extensions/mcp/index.ts），这里
    // 再兜底调用一次——万一失败发生在 mcp 之后的步骤（如 /help 命令重名），
    // 已成功建立的 MCP 连接也不该被落下变成孤儿子进程
    await closeAllMcpConnections();
    console.error(`启动失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    rl.close();
    return;
  }

  const agent: Agent = new Agent(provider, system);

  console.log(`miniharness v1.0 —— 评测与可观测性（模型：${modelDesc}）`);
  console.log(
    `已加载扩展：${loaded.join("、")}。输入你的问题，/help 查看工具与命令，` +
      `/todos 查看待办列表，/permissions 查看权限规则，/mcp 查看已连接的 MCP server，` +
      `/trace 查看本次会话的执行轨迹，exit / quit 退出。\n`,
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
  // 退出前关闭 MCP 连接：filesystem server 是真实拉起的子进程，不主动关闭
  // stdin/stdout 管道会一直被引用，子进程也会变成没人管的孤儿进程
  await closeAllMcpConnections();
  // 退出前把本次会话的执行轨迹写成 JSON 文件：写盘失败只警告、不影响正常退出——
  // trace 是锦上添花的可观测性增强，绝不能因为它写不出去就拦住用户退出程序
  try {
    const traceFile = await writeTraceFile();
    console.log(`\x1b[90m  ✎ 本次会话的执行轨迹已写入 ${traceFile}（/trace 可在终端查看摘要）\x1b[0m`);
  } catch (err) {
    console.error(`[trace] 写入执行轨迹文件失败（已忽略）：${err instanceof Error ? err.message : String(err)}`);
  }
  rl.close();
}

void main();
