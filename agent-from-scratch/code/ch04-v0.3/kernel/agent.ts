// agent.ts —— 最小 Agent Loop（第 02 章新增，第 03 章接入扩展切点）
//
// Agent 的本质是一个循环：把用户请求交给模型 → 模型要么直接回答、要么「提议」调用工具
// → Harness 执行工具、把结果回填 → 模型基于新信息再决策……直到它给出最终回答。
// 值得反复体会：这个循环本身没有任何「智能」，决策全部来自模型；
// Harness（这个类）只负责忠实地执行与传话。
// 第 03 章在循环的固定位置埋下五个扩展切点（见 extensions.ts）——此后内核冻结，
// 后续每一章的能力都从这些切点与工具注册表长出来，循环本身不再改动。

import type { ChatMessage, ContentBlock, LLMProvider, TextBlock, ToolDef, ToolUseBlock } from "./llm.js";
import {
  runAfterResponse,
  runAfterTool,
  runBeforeRequest,
  runBeforeTool,
  runSessionStart,
} from "./extensions.js";
import { runTool, toolDefs } from "./tools.js";

/** 单次 run 的最大循环轮数：防止模型陷入「不停调工具」的死循环，白白烧 API 费用 */
const MAX_TURNS = 20;

export class Agent {
  /** 对话历史（messages 数组）就是 Agent 的全部记忆。
   *  跨会话记忆见第 04 章，上下文压缩见第 05 章——它们都建立在这个数组之上 */
  private messages: ChatMessage[] = [];

  /** session_start 钩子只在首次 run 前执行一次（一个 Agent 实例 = 一个会话） */
  private started = false;

  constructor(
    private provider: LLMProvider,
    private system: string,
    /** 可选的工具白名单：传入时本 Agent 只见到、只能执行名单内的工具；
     *  不传 = 全部注册工具可用。为第 07 章「只读子 Agent」预留 */
    private allowedTools?: string[],
  ) {}

  /** 本 Agent 可用的工具定义（设置了白名单时按名过滤） */
  private availableTools(): ToolDef[] {
    const allowed = this.allowedTools;
    const defs = toolDefs();
    return allowed ? defs.filter((d) => allowed.includes(d.name)) : defs;
  }

  /** 处理一条用户输入，驱动循环直到模型给出最终文本回答 */
  async run(userInput: string): Promise<string> {
    // 切点 session_start：给扩展一次机会向 system prompt 追加内容（第 04 章 AGENT.md 记忆的落点）
    if (!this.started) {
      this.system = await runSessionStart(this.system);
      this.started = true;
    }

    this.messages.push({ role: "user", content: userInput });

    for (let turn = 0; turn < MAX_TURNS; turn++) {
      // 切点 before_request：扩展可改写对话历史（第 05 章上下文压缩的落点）。
      // 注意替换的是 this.messages 本身——压缩必须作用于持久状态，只改发送副本毫无意义
      this.messages = await runBeforeRequest(this.messages);

      const res = await this.provider.chat({
        system: this.system,
        messages: this.messages,
        tools: this.availableTools(),
      });

      // 切点 after_response：纯观测（第 09 章 trace 的落点），不影响循环行为
      await runAfterResponse(res);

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
        // 白名单兜底：定义虽已过滤，但模型偶尔仍会调用未下发的工具名，须在执行侧再拦一道。
        // 名单外的调用不执行、也不走 before_tool（它根本不该出现，无需请示扩展）
        if (this.allowedTools && !this.allowedTools.includes(tu.name)) {
          const output = `错误：工具 "${tu.name}" 不在本 Agent 的允许工具清单内（可用：${this.allowedTools.join("、")}）`;
          await runAfterTool({ name: tu.name, input: tu.input, output });
          results.push({ type: "tool_result", tool_use_id: tu.id, content: output });
          continue;
        }
        // 切点 before_tool：扩展可拦截调用或改写入参（第 06 章权限确认的落点）。
        // 拦截不是异常：理由按「错误转字符串」惯例回给模型，让它换个做法
        const verdict = await runBeforeTool({ name: tu.name, input: tu.input });
        const input = verdict.action === "allow" ? verdict.input : tu.input;
        const output =
          verdict.action === "allow"
            ? await runTool(tu.name, input)
            : `错误：工具调用被拦截——${verdict.reason}`;
        // 切点 after_tool：纯观测（第 09 章 trace 的落点），看到的是实际执行的入参与结果
        await runAfterTool({ name: tu.name, input, output });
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
