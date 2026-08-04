// extensions/context/strategies.ts —— 压缩策略：接口与默认实现（第 05 章新增）
//
// 这个文件是本章「压缩策略可替换」的落点：把「要不要压缩」（由 index.ts 判断阈值）
// 和「具体怎么压缩」（本文件）拆成两层，换一种压缩算法只需要换 CompressionStrategy
// 这一个函数，index.ts 里接 before_request 钩子的接线代码完全不用动。
//
// 默认策略用确定性的「滑动窗口 + 早期消息折叠」，而不是调用模型做真正的摘要——
// 调用模型摘要本身要再发一次请求（占轮次、花钱、还要处理它自己的失败），对讲清楚
// 「压缩是什么」这件事是不必要的复杂度。真正的摘要式压缩（Claude Code 的 /compact
// 就是这么做的）作为练习留给你：把下面 createSlidingWindowStrategy 的返回值
// 换成一次调用 LLMProvider 生成的摘要，CompressionStrategy 这个接口一个字都不用改
// ——这正是「策略可替换」这个设计要证明的事。

import type { ChatMessage } from "../../kernel/llm.js";

/** 压缩策略的输入：当前完整对话历史 + 已估算出的 token 数（供策略判断压缩力度） */
export interface CompressionInput {
  messages: ChatMessage[];
  estimatedTokens: number;
}

/**
 * 压缩策略：接收当前对话历史，返回压缩后的新数组。
 *
 * 约定：
 *   1. 纯函数——不修改入参数组、不依赖模块级状态，方便替换也方便单测；
 *   2. 认为不需要压缩时（比如消息数太少，折叠了也省不了多少），原样返回入参里的
 *      messages 引用（不要 return [...messages]，那样调用方无法用 === 判断「没变化」）。
 *
 * 语义与内核 before_request 钩子「返回新数组即替换持久状态」完全一致——本扩展只是
 * 在 index.ts 判断达到 token 阈值时，才把 messages 交给策略处理。
 */
export type CompressionStrategy = (input: CompressionInput) => ChatMessage[];

export interface SlidingWindowOptions {
  /** 无条件保留最近几轮完整的「assistant + user」交互（原文不折叠） */
  keepRecentTurns: number;
  /** 折叠进摘要里的「原始任务」文本最多保留几个字符，防止摘要本身无限变长 */
  maxOriginalTaskChars: number;
}

const DEFAULT_OPTIONS: SlidingWindowOptions = { keepRecentTurns: 3, maxOriginalTaskChars: 200 };

/**
 * 默认压缩策略：滑动窗口 + 早期消息折叠成一条摘要。
 *
 * 关键约束——Anthropic Messages API 要求 messages 数组里 user / assistant 角色
 * 严格交替，压缩后决不能破坏这一点。agent.ts 的循环保证了每次调用 before_request 时，
 * messages 一定是奇数长度、以 user 开头、以 user 结尾（阅读 kernel/agent.ts 的
 * run() 可以验证这个不变量）。于是压缩只能「整体替换掉最早的一段前缀」为**一条**
 * user 消息，再拼上「最近 keepRecentTurns 轮」（assistant, user, assistant, user…
 * 偶数条、以 assistant 开头）——一条 user 摘要接一段以 assistant 开头的尾巴，
 * 交替关系仍然成立。
 *
 * 已知例外：模型空回复、或上一轮请求异常时，这个不变量不严格成立（对应
 * agent.ts 里两条既有的边界路径），极端情况下压缩结果可能不满足严格交替——
 * 教学阶段不做额外防御，留意即可。
 */
export function createSlidingWindowStrategy(options: Partial<SlidingWindowOptions> = {}): CompressionStrategy {
  const opts = { ...DEFAULT_OPTIONS, ...options };

  return ({ messages }) => {
    const recentCount = opts.keepRecentTurns * 2;
    const cutIndex = messages.length - recentCount;
    // 前缀不足 3 条（不够一整轮「user → assistant → user」）时，折叠意义不大，
    // 直接原样返回——同时这也挡住了 cutIndex 为负数时 slice 语义跑偏的风险
    if (cutIndex < 3) return messages;

    const dropped = messages.slice(0, cutIndex);
    const recent = messages.slice(cutIndex);
    const toolResultCount = countToolResults(dropped);
    const originalTask = truncateForSummary(extractText(dropped[0]), opts.maxOriginalTaskChars);

    const summary: ChatMessage = {
      role: "user",
      content:
        `[上下文压缩] 原始任务：${originalTask}\n` +
        `已省略中间 ${dropped.length} 条历史消息（含 ${toolResultCount} 次工具调用结果），` +
        "仅保留任务描述与最近的对话。如果接下来的回答需要被省略部分的细节，请重新提问或让我重新执行相关操作。",
    };

    return [summary, ...recent];
  };
}

/** 统计一组消息里 tool_result 块的数量：如实告诉模型「折叠掉了几次工具调用」，
 *  而不是含糊地只说「省略了几条消息」 */
function countToolResults(messages: ChatMessage[]): number {
  let count = 0;
  for (const m of messages) {
    if (Array.isArray(m.content)) count += m.content.filter((b) => b.type === "tool_result").length;
  }
  return count;
}

/** 取一条消息「看得见的文本」：字符串内容直接返回；内容块数组则拼接文本/工具结果，
 *  工具调用只留一个占位提示（入参本身不是给人读的摘要素材） */
function extractText(message: ChatMessage): string {
  if (typeof message.content === "string") return message.content;
  return message.content
    .map((b) => {
      if (b.type === "text") return b.text;
      if (b.type === "tool_result") return b.content;
      if (b.type === "tool_use") return `[调用了工具 ${b.name}]`;
      return "";
    })
    .join("\n");
}

function truncateForSummary(text: string, maxChars: number): string {
  const trimmed = text.trim();
  return trimmed.length > maxChars ? `${trimmed.slice(0, maxChars)}...` : trimmed;
}
