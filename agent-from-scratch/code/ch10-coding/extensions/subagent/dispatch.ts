// extensions/subagent/dispatch.ts —— 子 Agent 的构造与运行（第 07 章新增）
//
// “派生一个子 Agent”在这里就是字面意思：new 一个 kernel/agent.ts 的 Agent 实例，
// 给它自己的 system prompt、给它一份（通常收窄过的）allowedTools，把一句任务描述
// 当作它唯一的一条用户输入，等它自己跑完整个循环，只取出它最终的文本回答。
// kernel/agent.ts 构造器第三个参数 allowedTools 从第 03 章内核冻结起就已经预留
// （见其上方注释「为第 07 章‘只读子 Agent’预留」），本章是它第一次被真正传值使用。
//
// 上下文隔离的真相很朴素：子 Agent 的 messages 数组是它自己 new 出来的、全新的私有
// 状态，跟主 Agent 的 messages 完全是两个对象，没有任何共享或拷贝。子 Agent 内部
// 产生的每一轮工具调用、每一次模型往返，都只活在它自己的 messages 里；dispatch
// 函数跑完之后这个实例就没人再引用了。主 Agent 从始至终只看到 dispatch_subagent
// 这一次工具调用的最终 tool_result——中间过程消失得干干净净，这正是“上下文隔离”
// 要达到的效果：子任务的调查细节不会占用主 Agent 之后每一轮请求都要携带的上下文。
//
// 但“隔离”不是绝对的：子 Agent 和主 Agent 用的是 kernel/extensions.ts 里同一份
// 全局钩子注册表与工具注册表（D20 定稿已明确：不做 per-agent 注册表，子 Agent
// 仍与父共享全局注册表）。这意味着子 Agent 调用工具时，一样会触发 permissions
// 扩展的 before_tool 裁决（如果给了它 write_file/run_command 这类工具，一样可能
// 弹出人工确认）、一样会触发 memory 扩展的 session_start（会重新读一遍 AGENT.md，
// 终端上会看到「已加载项目记忆」再打印一次）、一样会经过 context 扩展的 token
// 估算与压缩判断——这些扩展的内部状态（如 context 扩展的压缩次数、token 校准
// 系数）是模块级闭包变量，子 Agent 和主 Agent 共用同一份，不做隔离。全课程只有
// “对话历史”这一样东西是真正按 Agent 实例隔离的，如实交代这一点，好过假装
// 子 Agent 是一个完全独立的沙箱。

import { Agent } from "../../kernel/agent.js";
import type { LLMProvider } from "../../kernel/llm.js";

/** 子 Agent 默认的只读工具集：不显式传 allowed_tools 时的安全默认值，对应本章
 *  主打的教学场景——“调查/summarize 类子任务”，只看、不动手 */
export const READONLY_TOOLS = ["read_file", "list_files"];

/** 子 Agent 无论如何都拿不到的工具：
 *  - dispatch_subagent 本身：杜绝子 Agent 再派生子子 Agent（教学范围明确不做的复杂度）；
 *  - write_todos：待办列表是主 Agent 的规划工具，子任务的产出应该是一段文字结论，
 *    不应该反过来改动主 Agent 的计划表 */
const FORBIDDEN_FOR_SUBAGENT = new Set(["dispatch_subagent", "write_todos"]);

export interface DispatchOptions {
  provider: LLMProvider;
  /** 子 Agent 的 system prompt。这里直接复用主 Agent 的 buildSystemPrompt()——子 Agent
   *  不需要一份特制的人设，它就是“同一个 miniharness”，只是这一次只被分派了一件事、
   *  只被给了一部分工具 */
  system: string;
}

/** 派生一个子 Agent 独立跑完 task，返回它的最终文本回答。
 *  allowedTools 传 undefined 或空数组都视为“用默认只读集”——模型偶尔会传空数组
 *  而不是干脆不传这个字段，两种写法都不该意外让子 Agent 拿到全量工具 */
export async function dispatchSubagent(
  options: DispatchOptions,
  task: string,
  allowedTools?: string[],
): Promise<string> {
  const requested = allowedTools && allowedTools.length > 0 ? allowedTools : READONLY_TOOLS;
  const filtered = requested.filter((name) => !FORBIDDEN_FOR_SUBAGENT.has(name));

  const subagent = new Agent(options.provider, options.system, filtered);
  return subagent.run(task);
}
