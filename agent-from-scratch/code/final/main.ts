// main.ts —— 统稿版唯一入口：装配式方向装载（第 12 章）
//
// 全书前 11 章一共留下了三个入口：通用 REPL（main.ts）、编程方向（directions/coding/main.ts）、
// 数据方向（directions/data-analysis/main.ts）。三个文件里 80% 的代码逐字重复——建 provider、
// 装扩展、REPL 循环、退出收尾——只有「装哪些扩展、拼哪几节 prompt、用哪张权限表」不同。
// 统稿版把不同的部分收进方向包清单（directions/types.ts），相同的部分留在这一个文件里：
//
//     npm start                                     裸跑 = 纯基座 v1.0，不装任何方向
//     npm start -- --direction coding               编程 Agent
//     npm start -- --direction data-analysis        数据分析 Agent
//     npm start -- --direction coding,data-analysis 两个都装
//
// ch11 正文向你承诺过「正因为零耦合，合并才只是把两个目录放在一起」。这个入口就是那句话的
// 证据：下面的装配逻辑对「coding」和「data-analysis」一无所知，它只认 DirectionPack 这份契约。
// 但请把 README 的「组合装载会碰头的地方」读完——**零耦合是真的，「组合了就没事」不是。**
//
// 【关于 MCP 的默认值】mcp 扩展要真的用 npx 拉起一个 server 子进程握手，是七个基座扩展里
// 唯一有启动开销的。默认值按场景取，保证与历史各章行为完全一致：裸跑时加载（= ch09 的
// 纯基座 v1.0），装了方向时不加载（= ch10/ch11 两个方向入口的既有取舍）。
// 想反过来就显式写 --mcp / --no-mcp。

import * as path from "node:path";
import * as readline from "node:readline/promises";
import { Agent } from "./kernel/agent.js";
import { listCommands, loadExtensions, registerCommand, runCommand } from "./kernel/extensions.js";
import type { Extension } from "./kernel/extensions.js";
import { createProvider } from "./kernel/llm.js";
import type { LLMProvider } from "./kernel/llm.js";
import { toolDefs } from "./kernel/tools.js";
import trace, { writeTraceFile } from "./extensions/trace/index.js";
import fileTools from "./extensions/file-tools/index.js";
import memory from "./extensions/memory/index.js";
import context from "./extensions/context/index.js";
import { createPermissionsExtension, defaultPolicy, type ConfirmFn, type PolicyRule } from "./extensions/permissions/index.js";
import { createSubagentExtension } from "./extensions/subagent/index.js";
import { closeAllMcpConnections, createMcpExtension } from "./extensions/mcp/index.js";
import { parseArgs } from "./cli.js";
import { createLineReader } from "./line-reader.js";
import type { DirectionPack } from "./directions/types.js";
import codingPack from "./directions/coding/index.js";
import dataAnalysisPack from "./directions/data-analysis/index.js";
import templatePack from "./directions/_template/index.js";
import { buildSystemPrompt } from "./prompts.js";

/** 全部可装载的方向包。自建方向包时，**唯一**需要改动方向包目录之外代码的地方就是这张表 */
const DIRECTIONS: Record<string, DirectionPack> = {
  [codingPack.name]: codingPack,
  [dataAnalysisPack.name]: dataAnalysisPack,
  [templatePack.name]: templatePack,
};

// ---------- system prompt 的装配 ----------

/** 从一节 prompt 里取「## 小标题」，用于多方向装载时说明各节的适用范围 */
function sectionTitle(section: string): string {
  return section.split("\n")[0].replace(/^#+\s*/, "").trim();
}

/**
 * 多方向同时装载时，在各方向小节**之前**插一节作用域声明。
 *
 * 为什么需要它：方向 prompt 是各章在「世界上只有我一个方向」的前提下写的，难免有绝对化的
 * 句子（data 方向那句「**任何**需要计算的结论都要用 run_analysis」就是典型），单独装载时是
 * 精准的引导，两个方向一起装就会越界管到编程任务头上。这一节不修改任何一方的原文——改原文
 * 会让两个方向包互相知道对方存在——只在前面声明「下面各节各管各的场景」。
 *
 * **它只是缓解，不是解决**：实测中仍然出现过编程任务被路由进数据沙箱的情况（见 README）。
 * 这本身就是本章要交代的事实：**组合不是免费的。**
 */
function buildScopeNote(packs: DirectionPack[]): string {
  // 没贡献 prompt 小节的方向包（比如还没填空的 _template）直接跳过：给它列一行
  // 「未提供额外准则」是纯噪声，而 system prompt 里的每一个字都要按轮付费
  const lines = packs
    .filter((p) => p.promptSections.length > 0)
    .map((p) => {
      const titles = p.promptSections.map((s) => `「${sectionTitle(s)}」`).join("、");
      return `- **${p.name}**（${p.description}）：对应下面的 ${titles} 各节`;
    });
  if (lines.length === 0) return ""; // 装的方向包全都没提供准则：这一节没有存在意义
  return [
    "## 本次会话装载的方向",
    "你同时具备以下几个方向的能力，下面各节的行为准则**各自只适用于对应方向的任务**：",
    ...lines,
    "判断当前任务属于哪个方向后，再按对应各节行事；不要把一个方向的硬性要求套到另一个方向的任务上。",
  ].join("\n");
}

// ---------- 主流程 ----------

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2), DIRECTIONS);
  if (typeof parsed === "string") {
    console.log(parsed);
    process.exitCode = parsed.startsWith("错误") ? 1 : 0;
    return;
  }
  const { packs } = parsed;
  // MCP 默认值：裸跑开（纯基座 v1.0），装了方向关（沿用 ch10/ch11 方向入口的取舍）
  const useMcp = parsed.mcp ?? packs.length === 0;

  // readline 必须在这里创建、并立刻挂上行队列：晚了会和权限确认抢 stdin，
  // 早了而不接住行就会丢掉管道输入（原因见 line-reader.ts 的头部注释）
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = createLineReader(rl);

  // system prompt = 基座（prompts.ts，一字未改）+［多方向时的作用域声明］+ 各方向小节。
  // filter 掉空串：作用域声明在「装的方向包都没提供准则」时会返回空串，不该留下空行
  const sections = packs.flatMap((p) => p.promptSections);
  const system = [buildSystemPrompt(), ...(packs.length > 1 ? [buildScopeNote(packs)] : []), ...sections]
    .filter((s) => s !== "")
    .join("\n\n");

  let provider: LLMProvider;
  try {
    provider = createProvider();
  } catch (err) {
    // 未配置 API key：打印中文配置引导后退出，不甩堆栈吓人
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    rl.close();
    return;
  }

  // 权限规则表 = 各方向的规则（按 --direction 顺序）+ 通用 defaultPolicy。规则表第一条命中的
  // 说了算，所以方向规则一律前置；各方向的规则只点名自己的工具名，作用域不相交，谁先谁后都一样
  const policy: PolicyRule[] = [...packs.flatMap((p) => p.policy ?? []), ...defaultPolicy];
  // 确认渠道走与主循环同一个输入队列（理由见 line-reader.ts）。读不到行——输入流关闭、
  // 管道已喂完——一律视为拒绝：确认机制存在的意义就是 default deny
  const confirm: ConfirmFn = async (call, reason) => {
    console.log(`\x1b[33m  ⚠ 需要确认：${call.name} ${JSON.stringify(call.input)}\x1b[0m`);
    console.log(`\x1b[33m    原因：${reason}\x1b[0m`);
    const answer = await ask("    是否允许？(y/N) > ");
    // 输入流已结束时 ask 直接返回 null，连提示符都不会打印——如果这里不补一句，
    // 使用者只会看到「⚠ 需要确认」然后没有下文，无从知道系统已经替他做了拒绝的决定。
    // 拦截本身是可靠的，但**拦截要看得见**才算数（ch06 的调性，组合装载下只会更重要）
    if (answer === null) console.log("\x1b[90m    （输入流已结束，按拒绝处理）\x1b[0m");
    return answer !== null && ["y", "yes"].includes(answer.trim().toLowerCase());
  };

  let loaded: string[];
  try {
    // 基座扩展的顺序与 ch09 完全一致（trace 必须排第一，理由见 extensions/trace/index.ts），
    // 方向扩展一律追加在后面：基座行为不因为装了方向而改变
    const base: Extension[] = [
      trace,
      fileTools,
      memory,
      context,
      createPermissionsExtension({ policy, confirm }),
      createSubagentExtension({ provider, system }),
    ];
    if (useMcp) {
      // 只接一个 server：官方 filesystem 参考实现，通过 npx 拉起（已由 devDependency 预装，
      // 无需联网），只允许它访问项目内 mcp-sandbox/ 这一个安全的示例目录
      base.push(
        createMcpExtension({
          servers: [
            {
              name: "filesystem",
              command: "npx",
              args: ["mcp-server-filesystem", path.resolve(process.cwd(), "mcp-sandbox")],
            },
          ],
        }),
      );
    }
    loaded = await loadExtensions([...base, ...packs.flatMap((p) => p.extensions)]);

    // /help 与扩展走的是同一个注册口：内核对谁都不特殊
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
    // 工具/命令重名、MCP server 连不上、扩展初始化出错……都是启动期配置错误：启动即失败，
    // 但只打印 message、不甩堆栈。重名尤其值得说清楚——两个方向包各带一个同名工具时，就是在
    // 这里当场炸掉，而不是留到运行时让模型面对两件同名不同义的「手」
    await closeAllMcpConnections();
    console.error(`启动失败：${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
    rl.close();
    return;
  }

  const agent = new Agent(provider, system);

  console.log(`miniharness v1.0 —— 统稿版（模型：${provider.name} / ${provider.model}）`);
  console.log(`已装载方向：${packs.length === 0 ? "无（纯基座 v1.0）" : packs.map((p) => p.name).join("、")}`);
  console.log(`已加载扩展：${loaded.join("、")}`);
  // 方向包自己要交代的信息（数据方向在这里把沙箱读写边界原样打印出来——
  // 那不是装饰，是安全能力的一部分：看不见的边界等于没有边界）
  for (const pack of packs) {
    for (const line of (await pack.banner?.()) ?? []) console.log(line);
  }
  console.log("\n输入你的问题，/help 查看工具与命令，exit / quit 退出。\n");

  for (;;) {
    const line = await ask("你 > ");
    if (line === null) break; // 输入流结束（Ctrl+D 或管道喂完）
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
      console.log(`\n${await agent.run(input)}\n`);
    } catch (err) {
      console.error(`\n[出错了] ${err instanceof Error ? err.message : String(err)}\n`);
    }
  }

  // 退出前收尾：关掉 MCP 子进程、把执行轨迹落盘（写盘失败只警告，不拦住退出）
  await closeAllMcpConnections();
  try {
    const traceFile = await writeTraceFile();
    console.log(`\x1b[90m  ✎ 本次会话的执行轨迹已写入 ${traceFile}（/trace 可在终端查看摘要）\x1b[0m`);
  } catch (err) {
    console.error(`[trace] 写入执行轨迹文件失败（已忽略）：${err instanceof Error ? err.message : String(err)}`);
  }
  rl.close();
}

void main();
