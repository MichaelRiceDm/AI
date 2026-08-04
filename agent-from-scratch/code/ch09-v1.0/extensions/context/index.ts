// extensions/context/index.ts —— 上下文工程扩展：token 估算、自动压缩、缓存命中观测（第 05 章新增）
//
// 内核冻结后第二个纯扩展能力（继 ch04 memory 之后），同样零内核改动。这个扩展做三件事：
//   1. 每次请求前估算对话历史的 token 数（tokenizer.ts），并用真实 usage 持续校准；
//   2. 估算值达到阈值时，交给可替换的 CompressionStrategy（strategies.ts）压缩历史，
//      挂在 before_request 钩子上——这正是 extensions.ts 为它预留的落点；
//   3. 每次响应后（after_response 钩子）观测 usage.cacheReadTokens，把「自动缓存命中」
//      这件事从抽象概念变成终端上一行看得见的数字。
//
// prompt caching 的教学口径（D20 决策⑥）：本扩展只**观测**缓存命中，不实现缓存本身——
// DeepSeek 等 OpenAI 兼容端点的 prompt cache 是端点自动生效的（重复的 system/前缀
// 命中即打折计费，学员这边不用做任何事）；Anthropic 的显式 cache_control 需要把
// ChatRequest.system 从 string 改成带缓存标记的结构，会破坏内核 llm.ts 的极简接口，
// 所以只讲原理、作延伸阅读，不在 miniharness 里实现。

import type { ChatMessage, LLMResponse } from "../../kernel/llm.js";
import type { Extension } from "../../kernel/extensions.js";
import { DEFAULT_CHARS_PER_TOKEN, estimateHistoryChars, estimateHistoryTokens, TokenCalibrator } from "./tokenizer.js";
import { createSlidingWindowStrategy } from "./strategies.js";
import type { CompressionStrategy } from "./strategies.js";

export type { CompressionInput, CompressionStrategy } from "./strategies.js";
export { createSlidingWindowStrategy } from "./strategies.js";

/** 触发压缩的估算 token 阈值。真实生产场景应该设成模型上下文窗口的 70%~85%
 *  （比如 200K 窗口设到 150K 左右，留出安全余量给下一轮回复和工具结果）；本课程
 *  快照把默认阈值设得很低（几千 token 量级），是为了让你在几轮工具调用内就能亲眼
 *  看到压缩触发，而不必真的堆出一个几十万 token 的会话。可用环境变量
 *  CONTEXT_TOKEN_THRESHOLD 覆盖，方便你自己调参数做实验 */
const DEFAULT_TOKEN_THRESHOLD = 6_000;

export interface ContextExtensionOptions {
  /** 触发压缩的估算 token 阈值，默认 DEFAULT_TOKEN_THRESHOLD（或环境变量覆盖） */
  tokenThreshold?: number;
  /** 压缩策略，默认滑动窗口策略（见 strategies.ts）。换成别的实现即可体验「策略可替换」 */
  strategy?: CompressionStrategy;
}

/** 工厂函数：需要自定义阈值或策略时调用它自己组装，而不是用下面的默认导出。
 *  main.ts 用的正是「不传参数」的默认导出——这是本扩展最常见的用法 */
export function createContextExtension(options: ContextExtensionOptions = {}): Extension {
  const envThreshold = Number(process.env.CONTEXT_TOKEN_THRESHOLD);
  const threshold = options.tokenThreshold ?? (Number.isFinite(envThreshold) && envThreshold > 0 ? envThreshold : DEFAULT_TOKEN_THRESHOLD);
  const strategy = options.strategy ?? createSlidingWindowStrategy();
  const calibrator = new TokenCalibrator();

  // 模块闭包状态：在 before_request → after_response 这一对钩子之间传递「这一轮发了
  // 多少估算字符」，供拿到真实 usage 后校准系数；同时给 /context 命令提供可读快照。
  // 简化取舍：状态是模块级闭包变量而非按会话隔离——教学场景里一个进程只服务一个
  // REPL 会话，足够用；真正的多会话服务端要把这些状态挂在每个会话对象上
  let lastEstimatedTokens = 0;
  let lastHistoryChars = 0;
  let compressionCount = 0;
  let lastUsage: LLMResponse["usage"];

  async function beforeRequest(messages: ChatMessage[]): Promise<ChatMessage[] | void> {
    lastHistoryChars = estimateHistoryChars(messages);
    const estimatedTokens = estimateHistoryTokens(messages, calibrator.current());
    lastEstimatedTokens = estimatedTokens;
    if (estimatedTokens < threshold) return; // 未达阈值：不返回值，内核保持历史原样

    const compressed = strategy({ messages, estimatedTokens });
    if (compressed === messages) return; // 策略自己判断「压缩了也没意义」，同样保持原样

    compressionCount += 1;
    const newTokens = estimateHistoryTokens(compressed, calibrator.current());
    lastEstimatedTokens = newTokens;
    console.log(
      `\x1b[90m  ⊙ 上下文压缩触发（第 ${compressionCount} 次）：估算 ${estimatedTokens} → ${newTokens} token，` +
        `消息数 ${messages.length} → ${compressed.length}\x1b[0m`,
    );
    return compressed;
  }

  async function afterResponse(res: LLMResponse): Promise<void> {
    // 个别兼容端点不返回 usage：静默跳过，估算系数保持上一次校准的值不变
    if (!res.usage) return;
    lastUsage = res.usage;
    // kernel/llm.ts 的 TokenUsage 注释已言明：Anthropic 的 inputTokens 不含
    // cacheReadTokens（DeepSeek 的则已包含），所以这里统一相加成「这段历史实际
    // processed 的 token 总量」再喂给校准器——否则高缓存命中的 Anthropic 会话会把
    // 估算系数带向「低估未来 token 数」，正好反了「宁可估多」的取舍方向
    calibrator.calibrate(lastHistoryChars, res.usage.inputTokens + (res.usage.cacheReadTokens ?? 0));

    // prompt caching 实测：cacheReadTokens 是本轮命中缓存、按打折价（甚至免费）
    // 计费的 input token 数。它完全是端点自动发生的——没有任何显式配置，纯观测
    if (res.usage.cacheReadTokens !== undefined && res.usage.cacheReadTokens > 0 && res.usage.inputTokens > 0) {
      const pct = Math.round((res.usage.cacheReadTokens / res.usage.inputTokens) * 100);
      console.log(
        `\x1b[90m  ⧉ prompt cache 命中 ${res.usage.cacheReadTokens}/${res.usage.inputTokens} input token（约 ${pct}%），这部分按打折价计费\x1b[0m`,
      );
    }
  }

  /** /context 命令：查看当前的估算系数、压缩触发情况与最近一次真实 usage */
  function showContext(): string {
    const lines = [
      `估算系数：每 token ≈ ${calibrator.current().toFixed(2)} 字符（初始值 ${DEFAULT_CHARS_PER_TOKEN}，随每次真实 usage 持续校准）`,
      `最近一次估算的对话历史 token 数：约 ${lastEstimatedTokens}`,
      `压缩阈值：${threshold} token（可用环境变量 CONTEXT_TOKEN_THRESHOLD 调整）`,
      `已触发压缩次数：${compressionCount}`,
    ];
    if (lastUsage) {
      const cache = lastUsage.cacheReadTokens !== undefined ? `，cacheRead=${lastUsage.cacheReadTokens}` : "";
      lines.push(`最近一次真实 usage：input=${lastUsage.inputTokens} output=${lastUsage.outputTokens}${cache}`);
    } else {
      lines.push("尚未收到任何真实 usage（当前端点可能不返回 usage 字段，或还没发起过请求）");
    }
    return lines.join("\n");
  }

  return {
    name: "context",
    register(api) {
      api.registerHook("before_request", beforeRequest);
      api.registerHook("after_response", afterResponse);
      api.registerCommand("context", showContext, "查看 token 估算、压缩触发情况与最近一次真实 usage（含 prompt cache 命中）");
    },
  };
}

/** 默认实例：main.ts 直接用这个即可，与 file-tools / memory 两个扩展的默认导出用法一致。
 *  想换压缩策略或阈值？改用 createContextExtension({ strategy, tokenThreshold }) 自己组装 */
export default createContextExtension();
