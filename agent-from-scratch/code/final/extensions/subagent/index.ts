// extensions/subagent/index.ts —— 规划与 Subagent 扩展（第 07 章新增）
//
// 内核冻结后第四个纯扩展能力（继 ch04 memory、ch05 context、ch06 permissions 之后），
// 同样零内核改动。本章两件事共用一个扩展目录，因为它们服务同一个教学主题
// ——“先规划、再分派执行”：
//   1. write_todos 工具 + /todos 命令（todos.ts）：把任务拆解显式化成一份看得见的清单；
//   2. dispatch_subagent 工具（dispatch.ts）：主 Agent 可以把清单里的一项子任务整个
//      派发给一个新派生的、能力可收窄的子 Agent 去独立完成，只拿回它的最终结论。
// 两者合起来演示的编排模式——主 Agent 拆 todo → 把“调查类”待办分派给只读子 Agent →
// 汇总子 Agent 的结论、更新 todo 状态 → 继续完成清单里剩下的项——正是本章 README
// 里那次完整运行演示要还原的过程。
//
// dispatch_subagent 需要一个 LLMProvider 才能派生子 Agent，这是本扩展没有默认导出、
// 必须由 main.ts 显式调用工厂函数传入的原因——与 ch06 permissions 扩展依赖外部的
// confirm 渠道是同一种取舍（工厂函数模式：谁需要外部资源，谁就不给默认导出）。

import type { Extension } from "../../kernel/extensions.js";
import type { LLMProvider, ToolDef } from "../../kernel/llm.js";
import { dispatchSubagent, READONLY_TOOLS } from "./dispatch.js";
import { formatTodos, getTodos, setTodos, type TodoItem, type TodoStatus } from "./todos.js";

export type { TodoItem, TodoStatus } from "./todos.js";
export { READONLY_TOOLS } from "./dispatch.js";

// ---------- 工具一：write_todos ----------

const writeTodosDef: ToolDef = {
  name: "write_todos",
  description:
    "整体提交/更新当前任务的待办列表（本次调用会完全替换上一次的列表，不是增量修改，" +
    "所以每次都要带上完整清单，包括之前已完成、这次并未变化的项）。" +
    "适合在开始一个包含多个步骤的复杂任务前，先把它拆解成清单，并在每完成一步后把" +
    "对应项的 status 更新为 completed。status 只能是 pending / in_progress / completed " +
    "三者之一，建议同一时刻最多一项处于 in_progress。",
  input_schema: {
    type: "object",
    properties: {
      todos: {
        type: "array",
        description: "完整的待办列表（会整体替换旧列表）",
        items: {
          type: "object",
          properties: {
            content: { type: "string", description: "这一项要做的事，用一句话描述清楚" },
            status: { type: "string", enum: ["pending", "in_progress", "completed"] },
          },
          required: ["content", "status"],
        },
      },
    },
    required: ["todos"],
  },
};

function isTodoStatus(v: unknown): v is TodoStatus {
  return v === "pending" || v === "in_progress" || v === "completed";
}

/** 校验 + 落地一份完整待办列表。校验失败同样返回错误字符串——沿用内核工具的惯例，
 *  让模型自己读错误描述、修正参数重试 */
async function runWriteTodos(input: Record<string, unknown>): Promise<string> {
  const raw = input.todos;
  if (!Array.isArray(raw)) return "错误：todos 参数必须是数组";

  const items: TodoItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (typeof entry !== "object" || entry === null) return `错误：todos[${i}] 必须是对象`;
    const content = (entry as Record<string, unknown>).content;
    const status = (entry as Record<string, unknown>).status;
    if (typeof content !== "string" || content === "") return `错误：todos[${i}].content 必须是非空字符串`;
    if (!isTodoStatus(status)) return `错误：todos[${i}].status 必须是 pending / in_progress / completed 之一`;
    items.push({ content, status });
  }

  const saved = setTodos(items);
  console.log(`\x1b[36m  ☰ 待办列表已更新（共 ${saved.length} 项）\x1b[0m`);
  return formatTodos(saved);
}

// ---------- 工具二：dispatch_subagent ----------

function buildDispatchSubagentDef(): ToolDef {
  return {
    name: "dispatch_subagent",
    description:
      "派生一个独立的子 Agent 去完成一件子任务。子 Agent 有自己全新的对话历史，" +
      "既读不到你之前的对话内容，它执行过程中的中间步骤（工具调用细节、多轮推理）" +
      "也不会带回来——只把它最终给出的结论文本，作为这次调用的结果返回给你。" +
      "适合「调查一个目录、读一堆文件后给出摘要」这类可以独立完成、不需要你完整" +
      "对话上下文的子任务，能避免子任务的调查细节挤占你自己之后每一轮都要携带的上下文。" +
      `不传 allowed_tools 时子 Agent 默认只读（只能用 ${READONLY_TOOLS.join(" / ")}），` +
      "适合纯调查类任务；如果子任务确实需要写文件或执行命令，显式传入 allowed_tools " +
      "数组列出要开放的工具名。子 Agent 不能再派生子 Agent，allowed_tools 里传 " +
      "dispatch_subagent 也会被忽略；同理它也拿不到 write_todos——待办列表由你自己维护。",
    input_schema: {
      type: "object",
      properties: {
        task: {
          type: "string",
          description: "交给子 Agent 的完整任务描述，写清楚要做什么、期望得到什么样的结论",
        },
        allowed_tools: {
          type: "array",
          items: { type: "string" },
          description: `子 Agent 允许使用的工具名单；不传时默认只读（${READONLY_TOOLS.join(", ")}）`,
        },
      },
      required: ["task"],
    },
  };
}

export interface SubagentExtensionOptions {
  /** 派生子 Agent 时复用的模型连接——与主 Agent 共用同一个 provider 实例，
   *  子任务不需要（也不应该）切换到另一个模型 */
  provider: LLMProvider;
  /** 子 Agent 的 system prompt，main.ts 传入与主 Agent 相同的 buildSystemPrompt() 结果 */
  system: string;
}

/** 工厂函数：main.ts 显式调用并传入 provider + system。没有默认导出——道理同
 *  ch06 permissions：dispatch_subagent 天生依赖一个外部资源（LLMProvider），
 *  没有哪种默认值对所有场景都合适 */
export function createSubagentExtension(options: SubagentExtensionOptions): Extension {
  async function runDispatchSubagent(input: Record<string, unknown>): Promise<string> {
    const task = input.task;
    if (typeof task !== "string" || task === "") return "错误：task 参数必须是非空字符串";

    const rawAllowed = input.allowed_tools;
    let allowedTools: string[] | undefined;
    if (rawAllowed !== undefined) {
      if (!Array.isArray(rawAllowed) || rawAllowed.some((t) => typeof t !== "string")) {
        return "错误：allowed_tools 必须是字符串数组";
      }
      allowedTools = rawAllowed as string[];
    }

    const brief = task.length > 80 ? `${task.slice(0, 80)}...` : task;
    console.log(`\x1b[36m  ▶ 派生子 Agent 执行子任务：${brief}\x1b[0m`);
    const result = await dispatchSubagent(options, task, allowedTools);
    console.log("\x1b[36m  ◀ 子 Agent 已完成（其对话历史与中间工具调用不会进入主 Agent 上下文）\x1b[0m");
    return result;
  }

  return {
    name: "subagent",
    register(api) {
      api.registerTool(writeTodosDef, runWriteTodos);
      api.registerCommand("todos", () => formatTodos(getTodos()), "查看当前待办列表");
      api.registerTool(buildDispatchSubagentDef(), runDispatchSubagent);
    },
  };
}
