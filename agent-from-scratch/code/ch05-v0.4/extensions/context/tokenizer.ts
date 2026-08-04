// extensions/context/tokenizer.ts —— token 估算与用真实 usage 校准（第 05 章新增）
//
// 为什么需要「估算」：本课程零运行时依赖，不引入任何官方 tokenizer 库（那本身就是
// 一个不小的依赖，且每家模型的分词器都不同，装哪个都不通用）。业界通用的做法是按
// 字符数粗估——OpenAI 官方文档就建议英文按 4 字符/token。中文字符通常比英文「更贵」
// （常见 1~2 字符/token），这里选一个更保守的默认系数：宁可估多、不要估少——
// 压缩触发晚了会真的爆上下文窗口，触发早了不过是多压缩一次，代价不对等。
//
// 为什么还需要「校准」：字符估算终究是猜的，必然有系统性偏差。内核已经把每次请求
// 的真实 token 用量透传出来了（llm.ts 的 TokenUsage，D20 决策①）——用真实值持续
// 修正估算系数，估算就会越用越准，而不是全程靠蒙。TokenCalibrator 就做这一件事。

import type { ChatMessage } from "../../kernel/llm.js";

/** 估算系数的初始值：约定「每 1 个 token 对应 3 个字符」。这不是精确值，
 *  只是一个合理的起点——calibrate() 会用真实 usage 很快把它修正到贴近实际的水平 */
export const DEFAULT_CHARS_PER_TOKEN = 3;

/** 统计一条消息「看得见的文本」总字符数：文本块、工具结果原样计入；
 *  工具调用的入参按 JSON 序列化后的长度计入（模型确实要为这段 JSON 付费） */
function messageChars(message: ChatMessage): number {
  if (typeof message.content === "string") return message.content.length;
  return message.content.reduce((sum, block) => {
    if (block.type === "text") return sum + block.text.length;
    if (block.type === "tool_result") return sum + block.content.length;
    if (block.type === "tool_use") return sum + block.name.length + JSON.stringify(block.input).length;
    return sum;
  }, 0);
}

/** 估算整段对话历史的字符数。注意不含 system prompt——before_request 钩子的签名
 *  （内核冻结、不可再改）只传 messages，拿不到 system；system 由 AGENT.md 记忆撑大后
 *  也可能有数千字符，这是本估算的已知局限。这个局限在实践中问题不大——见下方
 *  TokenCalibrator 的说明：它恰好让校准系数偏向保守，与「宁可估多」的取舍同向 */
export function estimateHistoryChars(messages: ChatMessage[]): number {
  return messages.reduce((sum, m) => sum + messageChars(m), 0);
}

/** 估算整段对话历史的 token 数 */
export function estimateHistoryTokens(messages: ChatMessage[], charsPerToken = DEFAULT_CHARS_PER_TOKEN): number {
  return Math.ceil(estimateHistoryChars(messages) / charsPerToken);
}

/**
 * 用真实 usage 持续校准估算系数。
 *
 * 用法：每次请求前记下「估算字符数」，拿到响应的真实 usage 后调用 calibrate()——
 * 用「这次实际发了多少字符」除以「官方说消耗了多少 input token」反推一个更准的
 * 系数，再与旧系数做指数滑动平均（避免单次异常 usage 把系数带偏太多）。
 *
 * 有意思的副作用：传入 calibrate() 的「估算字符数」只统计了 messages 数组，
 * 不含 system prompt 与工具定义的开销，而真实 inputTokens 是三者之和——分母天然
 * 偏大，算出来的系数会偏保守（意味着未来同样字符数会被估成更多 token）。这恰好
 * 顺着「宁可估多不要估少」的取舍走，不需要额外代码去单独跟踪 system/tools 的体积。
 */
export class TokenCalibrator {
  private charsPerToken: number;

  constructor(initial: number = DEFAULT_CHARS_PER_TOKEN) {
    this.charsPerToken = initial;
  }

  /** 当前估算系数（每 token 对应几个字符） */
  current(): number {
    return this.charsPerToken;
  }

  /** smoothing 是滑动平均的权重：越大越快跟随最新一次实测，默认 0.3 是「较快跟随但不至于抖动」的经验值 */
  calibrate(estimatedChars: number, actualInputTokens: number, smoothing = 0.3): void {
    if (estimatedChars <= 0 || actualInputTokens <= 0) return;
    const observed = estimatedChars / actualInputTokens;
    // 限幅：网络抖动、端点返回诡异 usage 等异常情况下，单次实测值可能离谱，
    // 裁到 [1, 8] 这个明显合理的区间内，避免一次坏数据把系数带崩
    const clamped = Math.min(Math.max(observed, 1), 8);
    this.charsPerToken = this.charsPerToken * (1 - smoothing) + clamped * smoothing;
  }
}
