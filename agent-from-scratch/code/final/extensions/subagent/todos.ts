// extensions/subagent/todos.ts —— 待办列表状态（第 07 章新增）
//
// “规划”在 miniharness 里就落成一份显式的待办列表：模型每次调用 write_todos 时把
// 完整清单整体提交（不是“新增一条”“改一条状态”这类增量 patch）。这是 Claude Code
// 的 TodoWrite 工具同款设计：整体替换比增量 API 简单得多——模型自己在推理里维护
// 清单内容，Harness 只管原样存下最新一份、原样打印，不需要理解“这次改的是哪一条”。
//
// 为什么要有这个工具：复杂任务如果让模型“边想边做”，容易漏步骤，人也看不清进度。
// 先拆解成清单、把清单打印出来，是把“隐式的任务分解过程”变成“看得见的计划”——
// 这是本章“规划”能力的最小实现，配合下面 dispatch.ts 的子 Agent 编排一起使用：
// 清单里的一项如果是“调查类”子任务，可以整项派发给一个只读子 Agent 去独立完成。

export type TodoStatus = "pending" | "in_progress" | "completed";

export interface TodoItem {
  content: string;
  status: TodoStatus;
}

/** 模块级状态：与 context/memory/permissions 等扩展的状态取舍一致——一个进程服务
 *  一个 REPL 会话，模块闭包变量够用，没必要做成每个 Agent 实例私有的东西。
 *  正因为这份状态不属于任何一个 Agent 实例，主 Agent 与派生出的子 Agent 理论上会
 *  共用同一份列表——本章因此把 write_todos 明确排除在子 Agent 可用工具之外
 *  （见 dispatch.ts 的 FORBIDDEN_FOR_SUBAGENT），杜绝子任务顺手改了主任务的计划表 */
let todos: TodoItem[] = [];

/** 整体替换待办列表，返回替换后的状态 */
export function setTodos(next: TodoItem[]): TodoItem[] {
  todos = next;
  return todos;
}

export function getTodos(): TodoItem[] {
  return todos;
}

const STATUS_MARK: Record<TodoStatus, string> = {
  pending: "[ ]",
  in_progress: "[~]",
  completed: "[x]",
};

/** 格式化成人和模型都好读的清单文本；write_todos 的工具返回值与 /todos 命令共用
 *  同一份格式化逻辑，避免两处呈现的格式不一致 */
export function formatTodos(items: TodoItem[]): string {
  if (items.length === 0) return "（当前待办列表为空）";
  const lines = items.map((t, i) => `${i + 1}. ${STATUS_MARK[t.status]} ${t.content}`);
  const done = items.filter((t) => t.status === "completed").length;
  lines.push("", `进度：${done}/${items.length} 已完成`);
  return lines.join("\n");
}
