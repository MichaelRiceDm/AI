// extensions/trace/index.ts —— 可观测性扩展：结构化执行轨迹（第 09 章新增）
//
// 内核冻结后第六个纯扩展能力（继 ch04 memory、ch05 context、ch06 permissions、
// ch07 subagent、ch08 mcp 之后），同样零内核改动——也不需要新增任何 hook 切点。
// 「可观测性」在这里就是四个已有 hook 各自贡献一件事:
//   session_start   —— 记会话起点（时间戳）；
//   after_response  —— 每次模型响应后记一轮：轮号 + 这轮的真实 usage（D20 透传的
//                       inputTokens/outputTokens/cacheReadTokens）；
//   before_tool      —— 记一次工具调用「开始了」（用于量耗时）；
//   after_tool       —— 记这次调用「结束了」：名称、耗时、成功/失败、入参与输出预览。
// 不需要 before_request：上下文压缩已经是 ch05 context 扩展的职责，trace 只做观测、
// 不做任何决策，天然不需要在这个切点插手。
//
// 注册顺序有一个不显眼但重要的约束：本扩展的 before_tool 钩子必须比 permissions
// 排得靠前（main.ts 里 trace 在 permissions 之前加载）——runBeforeTool 是「任何一个
// deny 立即终止」的短路逻辑（见 kernel/extensions.ts），如果 permissions 排在前面
// 且判定拒绝，排在它后面的钩子根本不会被执行。trace 的 before_tool 钩子只记一个
// 时间戳、永远不做裁决，排在最前面既不影响任何裁决逻辑，又能保证「不管这次调用
// 最终是放行还是被拦截，trace 都记录到了它确实发生过」。

import type { Extension } from "../../kernel/extensions.js";
import {
  formatTraceSummary,
  noteSessionStart,
  noteToolCallEnd,
  noteToolCallStart,
  noteTurn,
  snapshotTrace,
} from "./record.js";
import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

export type { ToolCallTrace, TraceRecord, TraceTotals, TurnTrace } from "./record.js";
export { computeTotals, formatTraceSummary, resetTrace, snapshotTrace } from "./record.js";

const TRACE_DIR = ".trace";

/** 把当前执行轨迹写成一份 JSON 文件，供「事后」翻看——这正是本章 D16 设计里
 *  「可观测性」想要的东西：不是只能在终端滚屏时看一眼，而是留下一份可以随时
 *  重新打开的结构化记录。main.ts 在 REPL 退出前调用一次；evals/ 的判分逻辑更常见
 *  的用法是同进程内直接 import snapshotTrace()（见 evals/runner/harness.ts），
 *  不必读这份文件——落盘文件是给「人事后回来看」这条路准备的 */
export async function writeTraceFile(cwd: string = process.cwd()): Promise<string> {
  const dir = path.join(cwd, TRACE_DIR);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `trace-${Date.now()}.json`);
  await writeFile(file, JSON.stringify(snapshotTrace(), null, 2), "utf-8");
  return file;
}

const trace: Extension = {
  name: "trace",
  register(api) {
    api.registerHook("session_start", () => {
      noteSessionStart();
    });
    api.registerHook("after_response", (res) => {
      noteTurn(res.usage);
    });
    api.registerHook("before_tool", () => {
      noteToolCallStart();
    });
    api.registerHook("after_tool", (call) => {
      noteToolCallEnd(call.name, call.input, call.output);
    });
    api.registerCommand(
      "trace",
      () => formatTraceSummary(),
      "查看本次会话的执行轨迹摘要（轮数、工具调用明细、token 消耗）",
    );
  },
};

export default trace;
