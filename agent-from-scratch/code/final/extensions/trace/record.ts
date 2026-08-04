// extensions/trace/record.ts —— 执行轨迹的状态与纯函数（第 09 章新增）
//
// 这个文件不碰 hook 注册，只管「记什么、怎么记、怎么汇总」；index.ts 负责把这些函数
// 接到 hook 切点上。拆开是同一个理由：context/tokenizer.ts 与 strategies.ts 早已示范过——
// 状态与算法分离，方便评测脚本直接 import 纯函数做断言，不必关心 hook 接线细节。

import type { TokenUsage } from "../../kernel/llm.js";

/** 一轮模型请求-响应：这里的「轮」与 kernel/agent.ts 循环里的一次迭代一一对应，
 *  由 after_response 钩子驱动计数 —— 该钩子在每次模型响应后都会触发恰好一次 */
export interface TurnTrace {
  index: number;
  usage?: TokenUsage;
}

export interface ToolCallTrace {
  /** 这次调用发生在第几轮（对应 TurnTrace.index） */
  turn: number;
  name: string;
  /** 入参/输出的预览（截断），供人和评测脚本快速看懂「这次调用到底做了什么」，
   *  不做完整存档——原始内容已经打印在终端里，trace 只是一份结构化摘要 */
  inputPreview: string;
  outputPreview: string;
  durationMs: number;
  success: boolean;
}

export interface TraceRecord {
  sessionStart: string | null;
  turns: TurnTrace[];
  toolCalls: ToolCallTrace[];
}

export interface TraceTotals {
  turnCount: number;
  toolCallCount: number;
  toolFailureCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

const MAX_PREVIEW_CHARS = 200;

function preview(text: string): string {
  return text.length > MAX_PREVIEW_CHARS ? `${text.slice(0, MAX_PREVIEW_CHARS)}...` : text;
}

/** 一次工具调用是否「失败」，纯字符串启发式判断：全课程的工具错误约定统一以
 *  「错误：」开头，或包含「执行出错」「执行失败」「被拦截」这几种措辞（见
 *  kernel/tools.ts、extensions/permissions、extensions/mcp 的错误文案）。这不是协议
 *  自带的结构化字段——llm.ts 的 ToolResultBlock.is_error 全课程从未使用（第 02 章已
 *  说明原因：错误信息按普通字符串回填即可）。评测脚本如果需要 100% 精确判断，应该
 *  直接检查 outputPreview 的具体文案，而不要只依赖这个布尔值 */
function looksLikeFailure(output: string): boolean {
  return /^错误[:：]/.test(output) || /执行出错|执行失败|被拦截/.test(output);
}

/** 模块级状态：与 context/permissions 等扩展同样的取舍——一个进程记一份「会话」轨迹
 *  （REPL 里是一整个用户会话；evals 里因为每个任务各起一个子进程，天然就是「一个任务
 *  一份轨迹」，无需手动重置，见 evals/runner/harness.ts 的说明） */
let record: TraceRecord = { sessionStart: null, turns: [], toolCalls: [] };
let currentTurn = 0;

/** 待配对的工具调用开始时间队列。正常情况下 before_tool → after_tool 严格顺序配对
 *  （agent.ts 的循环里工具是逐个 await 执行的，不会有并发调用，队列深度恒为 0 或 1）。
 *  唯一的例外：allowedTools 白名单兜底路径——agent.ts 对不在白名单内的调用直接判错、
 *  跳过 before_tool 直接触发 after_tool（见 agent.ts 该分支的注释「名单外的调用不执行、
 *  也不走 before_tool」）。这种情况下这里的队列取不到配对的开始时间，durationMs 记为
 *  0，如实体现「这次没量到真实耗时」，不做假装精确的补偿计算 */
const pendingStarts: number[] = [];

/** 开始一次新的记录（新会话/新评测任务）。REPL 场景下不需要显式调用——一个进程一份
 *  轨迹；evals 场景下每个任务各起一个子进程，同样不需要调用，导出它只是为了让单元
 *  测试或未来的「同进程多会话」用法有路可走 */
export function resetTrace(): void {
  record = { sessionStart: null, turns: [], toolCalls: [] };
  currentTurn = 0;
  pendingStarts.length = 0;
}

export function noteSessionStart(): void {
  // 只记第一次：子 Agent（第 07 章 dispatch）会共用这份全局状态、也会触发自己的
  // session_start，不应该把主 Agent 早先记下的会话起点覆盖掉
  if (record.sessionStart === null) record.sessionStart = new Date().toISOString();
}

export function noteToolCallStart(): void {
  pendingStarts.push(Date.now());
}

export function noteTurn(usage: TokenUsage | undefined): void {
  currentTurn += 1;
  record.turns.push({ index: currentTurn, usage });
}

export function noteToolCallEnd(name: string, input: Record<string, unknown>, output: string): void {
  const start = pendingStarts.shift();
  const durationMs = start !== undefined ? Date.now() - start : 0;
  record.toolCalls.push({
    turn: currentTurn,
    name,
    inputPreview: preview(JSON.stringify(input)),
    outputPreview: preview(output),
    durationMs,
    success: !looksLikeFailure(output),
  });
}

/** 深拷贝快照：调用方拿到的是独立副本，不会意外改动内部状态 */
export function snapshotTrace(): TraceRecord {
  return JSON.parse(JSON.stringify(record)) as TraceRecord;
}

export function computeTotals(rec: TraceRecord = record): TraceTotals {
  const totals: TraceTotals = {
    turnCount: rec.turns.length,
    toolCallCount: rec.toolCalls.length,
    toolFailureCount: rec.toolCalls.filter((t) => !t.success).length,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
  };
  for (const t of rec.turns) {
    if (!t.usage) continue;
    totals.inputTokens += t.usage.inputTokens;
    totals.outputTokens += t.usage.outputTokens;
    totals.cacheReadTokens += t.usage.cacheReadTokens ?? 0;
  }
  return totals;
}

export function formatTraceSummary(rec: TraceRecord = record): string {
  const totals = computeTotals(rec);
  const lines = [
    `会话开始：${rec.sessionStart ?? "（尚未开始）"}`,
    `总轮数（模型请求-响应往返次数，含子 Agent 内部轮次）：${totals.turnCount}`,
    `工具调用：${totals.toolCallCount} 次（失败 ${totals.toolFailureCount} 次）`,
    `token 消耗：input=${totals.inputTokens} output=${totals.outputTokens} cacheRead=${totals.cacheReadTokens}`,
  ];
  if (rec.toolCalls.length > 0) {
    lines.push("", "工具调用明细：");
    for (const t of rec.toolCalls) {
      const mark = t.success ? "✓" : "✗";
      lines.push(`  [轮 ${t.turn}] ${mark} ${t.name}（${t.durationMs}ms）${t.inputPreview}`);
    }
  }
  return lines.join("\n");
}
