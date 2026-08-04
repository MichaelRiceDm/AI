// directions/coding/verify-loop/index.ts —— 验证循环扩展：两条路的对比样本（第 10 章 · 方向一新增）
//
// 一个编程 Agent 光会改代码还不够——改完得自己验一遍，看到红灯要接着修。本扩展把「改完
// 就验」这件事用**两条不同的路**实现出来，供正文对比讲，也是「在冻结内核上做产品化」时
// 一个很典型的张力样本：
//
//   路 A｜run_checks 工具（mode: "tool"）
//     给模型一件新「手」，靠 system prompt 引导它「改完就调 run_checks 自查」。
//     优点：灵活，模型可自行决定何时验、验哪几项；缺点：全凭模型自觉，它完全可能偷懒不验。
//
//   路 B｜before_request hook（mode: "hook"）
//     Harness 追踪「上一轮有没有改过文件」，只要改过，就在下一次请求模型前**自动**跑一遍
//     校验，并把结果作为一条消息**注入对话历史**，逼模型直面红灯。
//     优点：制度性强制，模型想躲都躲不掉；缺点：可能过度（哪怕模型明知没必要也照验不误）。
//
//   教学结论：工具 = 模型自觉（灵活、可能偷懒）vs hook = 制度强制（可靠、可能过度）。
//
// 【一个关键的架构约束，代码结构上要体现】
// 验证结果必须「注入对话历史」才能让模型看到并反应。五个 hook 切点里，只有两个能改写
// 发给模型的内容：before_request（可替换整段历史）和 before_tool（可拦截/改写单次调用）。
// after_tool 是**纯观测切点**——它的返回值被内核忽略（见 kernel/extensions.ts 的
// runAfterTool），拿它记账可以，靠它注入内容不行。所以路 B 的分工是刻意的：
//   · after_tool 只负责「观测」——记下「上一轮改过文件」这个事实（一个布尔标志）；
//   · before_request 才负责「注入」——真正把校验结果塞进历史。
// 想把注入写进 after_tool 是写不出来的，这个限制本身就是本章要讲清楚的点。

import type { ChatMessage, ToolDef } from "../../../kernel/llm.js";
import type { Extension } from "../../../kernel/extensions.js";
import { runProjectChecks, formatChecksReport, CHECK_NAMES } from "./checks.js";

/** 判断一次工具输出是否代表「成功」：沿用全课程统一的错误文案约定（与 trace 的启发式一致）。
 *  改文件成功了才需要触发验证——一次失败的 edit_file 没改动任何东西，不必自动校验 */
function toolSucceeded(output: string): boolean {
  return !(/^错误[:：]/.test(output) || /执行出错|执行失败|被拦截/.test(output));
}

/** 会「改动文件」的工具名——命中它们且成功，才需要在下一轮请求前自动校验 */
const WRITE_TOOLS = new Set(["edit_file", "write_file"]);

export type VerifyMode = "tool" | "hook" | "both";

export interface VerifyLoopOptions {
  /** 启用哪条路：tool（只给 run_checks 工具）/ hook（只自动校验注入）/ both（都开，演示用）。默认 tool */
  mode?: VerifyMode;
}

// ---------- run_checks 工具（路 A） ----------

const runChecksDef: ToolDef = {
  name: "run_checks",
  description:
    "运行当前项目的校验脚本（读取 package.json 的 scripts，跑其中的 typecheck / test / lint），" +
    "结构化返回每一项的成败与失败摘要。改完代码后应当调用它自查：看到红灯就继续修，直到全部转绿。" +
    "不传 checks 时跑全部存在的校验；也可以只跑指定的几项。",
  input_schema: {
    type: "object",
    properties: {
      checks: {
        type: "array",
        items: { type: "string" },
        description: `要跑的校验名子集（可选值：${CHECK_NAMES.join(" / ")}），不传则跑全部存在的`,
      },
    },
  },
};

async function runRunChecks(input: Record<string, unknown>): Promise<string> {
  let only: string[] | undefined;
  const raw = input.checks;
  if (raw !== undefined) {
    if (!Array.isArray(raw) || raw.some((c) => typeof c !== "string")) return "错误：checks 必须是字符串数组";
    only = raw as string[];
  }
  const report = await runProjectChecks(process.cwd(), only);
  console.log(`\x1b[90m  ✔ 已运行项目校验（${report.ran.map((r) => `${r.name}:${r.ok ? "绿" : "红"}`).join(" ") || "无可跑脚本"}）\x1b[0m`);
  return formatChecksReport(report);
}

// ---------- 自动校验（路 B） ----------

/** 工厂函数：按 mode 决定接哪条路。用工厂而非默认导出，是因为「走哪条路」是调用方
 *  （方向入口 main）要显式做的产品决策，没有一个对所有场景都对的默认路 */
export function createVerifyLoopExtension(options: VerifyLoopOptions = {}): Extension {
  const mode = options.mode ?? "tool";
  const enableTool = mode === "tool" || mode === "both";
  const enableHook = mode === "hook" || mode === "both";

  // 模块闭包状态：after_tool 观测到「改过文件」时置真，before_request 注入后清零。
  // 一个进程服务一个会话，用闭包变量足够——与 context/permissions 等扩展同款取舍
  let editedSinceLastRequest = false;

  /** after_tool（纯观测）：只记账，不注入。改文件成功 → 置标志，等 before_request 处理 */
  function afterTool(call: { name: string; output: string }): void {
    if (WRITE_TOOLS.has(call.name) && toolSucceeded(call.output)) editedSinceLastRequest = true;
  }

  /** before_request（可改写历史）：上一轮改过文件就自动跑校验，把结果作为一条 user 消息
   *  追加进历史，返回新数组——内核会用它替换掉持久的对话历史，模型下一步就必须面对这条消息 */
  async function beforeRequest(messages: ChatMessage[]): Promise<ChatMessage[] | void> {
    if (!editedSinceLastRequest) return; // 没改过文件：什么都不做，历史原样
    editedSinceLastRequest = false; // 先清零，避免注入的消息本身又触发下一轮注入

    const report = await runProjectChecks();
    const body = formatChecksReport(report);
    console.log(`\x1b[90m  ✔ 检测到上一轮有文件改动，已自动运行校验并注入结果（${report.allOk ? "绿灯" : "红灯"}）\x1b[0m`);
    const injected: ChatMessage = {
      role: "user",
      content:
        "【Harness 自动验证】你上一轮修改了文件，我已自动运行了项目校验，结果如下：\n\n" +
        body +
        "\n\n若上面存在红灯，请先修复再继续；若全部通过，可以继续完成任务。",
    };
    return [...messages, injected];
  }

  return {
    name: "verify-loop",
    register(api) {
      if (enableTool) api.registerTool(runChecksDef, runRunChecks);
      if (enableHook) {
        api.registerHook("after_tool", afterTool);
        api.registerHook("before_request", beforeRequest);
      }
    },
  };
}
