// cli.ts —— 命令行参数解析（第 12 章新增）
//
// 只管一件事：把 process.argv 翻译成「装哪几个方向包、开不开 MCP」。它对具体有哪些方向
// **一无所知**——方向表由 main.ts 传进来，本文件只按名字查表。加一个新方向包时这里不用改。
//
// 出错处理沿用全书的姿态：任何一处不合法都返回一句**中文说明 + 用法**，由调用方打印后退出。
// 启动期的输入错误要说人话，不甩堆栈——与「未配置 API key 时给配置引导」是同一件事。

import type { DirectionPack } from "./directions/types.js";

export interface CliOptions {
  /** 要装载的方向包，按命令行里出现的先后顺序 */
  packs: DirectionPack[];
  /** 未指定时为 undefined，由调用方按「装没装方向」决定默认值 */
  mcp?: boolean;
}

function buildUsage(directions: Record<string, DirectionPack>): string {
  return [
    "用法：npm start [-- 选项]",
    "",
    "  --direction <名字[,名字…]>  装载一个或多个方向包（逗号分隔，不带则裸跑纯基座 v1.0）",
    "  --mcp / --no-mcp            强制开启/关闭 MCP 扩展（默认：裸跑开启，装方向时关闭）",
    "  --help                      显示本说明",
    "",
    "可用方向：",
    ...Object.values(directions).map((p) => `  ${p.name.padEnd(15)} ${p.description}`),
    "",
    "示例：npm start -- --direction coding,data-analysis",
  ].join("\n");
}

/** 解析参数：成功返回 CliOptions，失败或 --help 返回一段要打印的文本 */
export function parseArgs(argv: string[], directions: Record<string, DirectionPack>): CliOptions | string {
  const usage = buildUsage(directions);
  const options: CliOptions = { packs: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--") continue; // 直接 `tsx main.ts -- --direction x` 时会多出这个分隔符，忽略即可
    if (arg === "--help" || arg === "-h") return usage;
    if (arg === "--mcp") {
      options.mcp = true;
    } else if (arg === "--no-mcp") {
      options.mcp = false;
    } else if (arg === "--direction" || arg.startsWith("--direction=")) {
      const value = arg.startsWith("--direction=") ? arg.slice("--direction=".length) : argv[++i];
      if (value === undefined || value.trim() === "") return `错误：--direction 后面要跟方向名。\n\n${usage}`;
      for (const name of value.split(",").map((s) => s.trim()).filter((s) => s !== "")) {
        const pack = directions[name];
        if (!pack) return `错误：未知的方向 "${name}"。可用方向：${Object.keys(directions).join("、")}。\n\n${usage}`;
        // 同一个方向写两遍会导致工具重复注册（内核会抛「不允许重名」），提前挡掉并说清楚——
        // 那个报错对使用者远不如「方向 "x" 被指定了多次」清楚
        if (options.packs.some((p) => p.name === name)) return `错误：方向 "${name}" 被指定了多次。`;
        options.packs.push(pack);
      }
    } else {
      return `错误：无法识别的参数 "${arg}"。\n\n${usage}`;
    }
  }
  return options;
}
