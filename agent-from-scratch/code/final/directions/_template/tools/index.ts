// directions/_template/tools/index.ts —— 方向工具（填空）
//
// 一个工具 = 一份给模型看的定义（ToolDef）+ 一个真正干活的 run 函数。定义是**契约**，
// run 是**实现**——这条分界线是 ch10 立下的「契约稳定、引擎可换」原则（D22 ⑦）：
// input_schema 与返回文本的格式一旦发布就别再改，底层怎么实现随时可以整块换掉。
//
// 【写工具描述就是在写 prompt】
// description 是模型决定「什么时候用这件手」的唯一依据，它比函数名重要得多。
// 抄 directions/coding/code-search/index.ts 里 grep 的写法：说清楚**做什么**、
// **什么场景该用**、**有哪些上限**，再补一句「优先用它，不要用 run_command 手搓」。
//
// 【返回值的两条铁律，全课程反复出现】
//   1. **一切结果都要有上限**：条数、单行宽度、总字符数——任何会进上下文的东西都得有天花板；
//   2. **出错不要抛异常，返回一句给模型看的中文错误**：错误信息是写给模型看的操作指引，
//      要告诉它「哪里错了、下一步该怎么改」，而不是甩一段堆栈。

import type { ToolDef } from "../../../kernel/llm.js";

/** 一个方向工具 = 定义 + 实现。index.ts 会把这个数组里的每一项注册进内核 */
export interface TemplateTool {
  def: ToolDef;
  run: (input: Record<string, unknown>) => Promise<string>;
}

// TODO：把下面这个例子取消注释、改成你自己的工具，然后加进 templateTools 数组
//
// const myToolDef: ToolDef = {
//   name: "my_tool",
//   description:
//     "一句话说清这件工具做什么。再说清什么场景该用它、返回什么格式、有什么上限。" +
//     "模型只能靠这段话决定要不要调用它——写得含糊，它就会用错或者干脆不用。",
//   input_schema: {
//     type: "object",
//     properties: {
//       query: { type: "string", description: "参数说明也要写清楚，包括取值范围与默认值" },
//     },
//     required: ["query"],
//   },
// };
//
// async function runMyTool(input: Record<string, unknown>): Promise<string> {
//   const query = input.query;
//   // 入参一律先校验：模型给的入参不保证合法，这是运行时边界，不是类型系统能管的地方
//   if (typeof query !== "string" || query === "") return "错误：query 参数必须是非空字符串";
//   return `TODO：在这里干活，把结果按固定格式返回（记得设上限）。收到的 query 是：${query}`;
// }

/** 本方向注册的全部工具。空数组 = 不给模型任何新的「手」 */
export const templateTools: TemplateTool[] = [
  // { def: myToolDef, run: runMyTool },
];
