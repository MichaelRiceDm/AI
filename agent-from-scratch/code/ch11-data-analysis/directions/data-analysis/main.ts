// directions/data-analysis/main.ts —— 方向二（数据分析）专用入口（第 11 章新增）
//
// 与 ch10 的 directions/coding/main.ts 结构对称：内核四文件、七个既有扩展全部原样复用，
// 本入口只做两件产品化的事——换一份 system prompt，换一组扩展装配。两个方向包平行独立，
// 谁也不依赖谁，这正是「方向包」这个组织方式想证明的事：**同一个冻结基座，可以长出
// 完全不同的产品，而它们之间零耦合。**
//
// 有意**不加载 mcp 扩展**：理由与方向一相同——mcp 要真的 npx 拉起一个 filesystem server
// 子进程握手，对一个聚焦「分析本地数据文件」的方向只是启动负担。想要 MCP 能力时，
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
import dataTools from "./data-tools/index.js";
import sandbox from "./sandbox/index.js";
import charts from "./charts/index.js";
import datasetProfile from "./dataset-profile/index.js";
import { permissionModelSupported } from "./sandbox/runner.js";
import { buildDataAnalysisSystemPrompt } from "./prompt.js";
import { chartsRoot, dataRoot, runsRoot, toDisplayPath } from "./workspace.js";

/** 方向专用的权限规则，放在通用 defaultPolicy 之前。
 *
 *  这里有一条值得停下来想清楚的规则：**run_analysis 直接放行**。它执行的是模型现写的
 *  代码，听起来比 ch06 里要人工确认的 run_command 危险得多，为什么反而不用确认？
 *  因为两者的防护层次不同：run_command 是「裸执行 + 靠规则表事后拦」，而 run_analysis
 *  跑在 Node 权限模型的沙箱里——读只给数据目录、写只给本次运行目录、禁子进程、带超时，
 *  越界由**运行时**在 fs 调用入口直接拒绝，不依赖我们把规则写得多全。
 *  换句话说：**有了真隔离，才谈得上免确认**。这也是本章相对 ch06 的推进——
 *  ch06 教「怎么拦」，本章教「怎么让越界压根做不到」。
 *  仍需记住沙箱的边界：它不拦网络（见 sandbox/runner.ts 顶部说明）。 */
const dataPolicy: PolicyRule[] = [
  { verdict: "allow", tools: ["load_csv", "query_data"], reason: "只读数据工具，不改变任何状态，直接放行" },
  { verdict: "allow", tools: ["render_chart"], reason: "只向产物目录写 SVG 图表文件，直接放行" },
  {
    verdict: "allow",
    tools: ["run_analysis"],
    reason: "在 Node 权限模型沙箱内执行：只能读数据目录、只能写本次运行目录、禁止子进程、带超时，直接放行",
  },
  ...defaultPolicy,
];

async function main(): Promise<void> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const system = buildDataAnalysisSystemPrompt();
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

  let loaded: string[];
  try {
    const permissions = createPermissionsExtension({ policy: dataPolicy, confirm: createCliConfirm(rl) });
    const subagent = createSubagentExtension({ provider, system });
    // trace 仍排第一位（它的 before_tool 要先于 permissions 记账，理由见 extensions/trace）；
    // 四个方向扩展排在基座扩展之后加载
    loaded = await loadExtensions([
      trace,
      fileTools,
      memory,
      context,
      permissions,
      subagent,
      dataTools,
      sandbox,
      charts,
      datasetProfile,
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

  // 启动横幅把沙箱的读写边界**原样打印出来**：一个看不见边界的沙箱，使用者无从判断
  // 自己交出去的是什么。这一步不是装饰，是安全能力的一部分
  const sandboxOk = await permissionModelSupported();
  console.log(`miniharness v1.0 · data —— 数据分析方向（模型：${modelDesc}）`);
  console.log(`已加载扩展：${loaded.join("、")}。`);
  console.log(`数据目录（沙箱只读）：${dataRoot()}`);
  console.log(`产物目录（沙箱可写）：${toDisplayPath(runsRoot())}/…，图表输出：${toDisplayPath(chartsRoot())}/`);
  console.log(
    sandboxOk
      ? `沙箱：已启用 Node 权限模型（node ${process.versions.node}）。`
      : `沙箱：\x1b[31m当前 Node ${process.versions.node} 不支持 --permission，run_analysis 将拒绝执行\x1b[0m（请升级到 22.13+）。`,
  );
  console.log(
    "\n把数据文件放进数据目录，直接提问，/help 查看工具与命令，/data 查看数据集画像，/trace 查看执行轨迹，exit / quit 退出。\n",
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
