// agent.ts —— 最小 Agent Loop（第 02 章新增，本章主角）
//
// Agent 的本质是一个循环：把用户请求交给模型 → 模型要么直接回答、要么「提议」调用工具
// → Harness 执行工具、把结果回填 → 模型基于新信息再决策……直到它给出最终回答。
// 值得反复体会：这个循环本身没有任何「智能」，决策全部来自模型；
// Harness（这个类）只负责忠实地执行与传话。课程后面的每一章，都是往这个循环上加能力。

import type { ChatMessage, ContentBlock, LLMProvider, TextBlock, ToolUseBlock } from "./llm.js";
import { runTool, toolDefs } from "./tools.js";

/** 单次 run 的最大循环轮数：防止模型陷入「不停调工具」的死循环，白白烧 API 费用 */
const MAX_TURNS = 20;

export class Agent {
  /** 对话历史（messages 数组）就是 Agent 的全部记忆。
   *  跨会话记忆见第 04 章，上下文压缩见第 05 章——它们都建立在这个数组之上 */
  private messages: ChatMessage[] = [];

  constructor(
    private provider: LLMProvider,
    private system: string,
  ) {}

  /** 处理一条用户输入，驱动循环直到模型给出最终文本回答 */
  async run(userInput: string): Promise<string> {
    this.messages.push({ role: "user", content: userInput });

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const res = await this.provider.chat({
        system: this.system,
        messages: this.messages,
        tools: toolDefs(),
      });

      // 防御：极端情况下（未建模的块被适配层全部过滤、或兼容端点返回空回复），
      // content 会是空数组。空 content 的 assistant 消息一旦进入历史，主流端点在
      // 下一次请求时会以 400 拒绝（消息正文不允许为空），整个会话从此无法继续。
      // 这里选择「不推入历史、直接结束本轮」，把重试的选择权交回给用户。
      if (res.content.length === 0) {
        return "（模型本轮返回了空回复，已丢弃、未写入历史，请换个问法重试）";
      }

      // 模型的回复必须原样进入历史——尤其是 tool_use 块：
      // 回填结果时 API 会校验每个 tool_use 的 id 都有对应的 tool_result
      this.messages.push({ role: "assistant", content: res.content });

      const toolUses = res.content.filter((b): b is ToolUseBlock => b.type === "tool_use");

      // 没有工具调用 = 模型认为信息已足够、任务完成，把文本块拼起来返回
      if (toolUses.length === 0) {
        const text = res.content
          .filter((b): b is TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n");
        // 显式消费 stopReason：为 "max_tokens" 时，模型不是「说完了」，而是被输出
        // 上限硬生生掐断。若不提示，用户会把半截回答当成完整结论——静默截断是
        // Agent 最隐蔽的一类失败，宁可多一行提示，也不能让它悄悄溜过去。
        if (res.stopReason === "max_tokens") {
          return `${text}\n（回答因达到 max_tokens 上限被截断）`;
        }
        return text;
      }

      // 逐个执行工具，结果通过 tool_use_id 与 tool_use 一一配对
      const results: ContentBlock[] = [];
      for (const tu of toolUses) {
        printToolCall(tu);
        const output = await runTool(tu.name, tu.input);
        results.push({ type: "tool_result", tool_use_id: tu.id, content: output });
      }

      // 工具结果以 user 角色回填——协议如此设计：工具结果被视为「环境的输入」，
      // 与用户消息同侧。随后进入下一轮循环，让模型基于结果再决策
      this.messages.push({ role: "user", content: results });
    }

    return `已达到单次运行的最大轮数（${MAX_TURNS}），先停在这里。可以换个问法或把任务拆小后继续。`;
  }
}

/** 在终端打印一行灰色的工具调用提示：让「模型正在做什么」对用户可见。
 *  \x1b[90m 是 ANSI 亮黑色（灰色），\x1b[0m 恢复默认色 */
function printToolCall(tu: ToolUseBlock): void {
  const args = JSON.stringify(tu.input);
  const brief = args.length > 120 ? `${args.slice(0, 120)}...` : args;
  console.log(`\x1b[90m  ⚙ ${tu.name} ${brief}\x1b[0m`);
}
