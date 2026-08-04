// directions/_template/evals/tasks.ts —— 毕业项目的评测任务（填空）
//
// 这是**毕业验收的地方**。第 09 章讲的那套评测框架，现在轮到你用它审自己的作品：
// 写 5 个任务，跑分成功率 **≥ 80%** 才算这个方向包可以发布（D16 定的 v1.0 发布线）。
// 把 ch09 教的质量门，变成你自己项目的发布线——这就是毕业项目的验收方式。
//
// 【一个任务由四样东西构成】
//   fixture   —— 一个 <10 个文件的固定小项目/数据集，放在 evals/fixtures/<你的目录>/；
//                 每次跑分都会复制一份到临时目录，跑完不互相污染；
//   prompts   —— 喂给 Agent 的指令（可以多轮）；
//   assert    —— 机判断言，返回 { pass, detail }；
//   category  —— 任务分类，毕业项目统一用 "custom"。
//
// 【判分务必机判优先】——这是全课程反复强调的一条：
//   · 有唯一答案的（数值、文件是否存在、测试红转绿）：直接判，完全确定；
//   · 开放式回答：让指令要求模型**最后单独一行按 `ANSWER: <值>` 输出结论**，断言只解析这一行
//     （ch11 的 evals/tasks/data.ts 就是这么做的）。**要判分，就先把输出变得可判。**
//   · LLM-as-judge 只作为最后手段——它自己就带噪声，会让你分不清是作品差还是裁判差。
//
// 【接进跑分器要改两个地方】（唯一需要动方向包之外代码的地方，各一行）
//   1. evals/tasks/index.ts：import 本文件的 templateEvalTasks，加进 ALL_TASKS；
//   2. evals/runner/harness.ts：在 directionExts 那个三目里加一行——
//      task.category === "custom" ? [你的扩展1, 你的扩展2] : …
//      注意评测装配 ≠ 产品装配：ch11 的 data 类任务就有意**不装** dataset-profile
//      （它的 session_start 会扫目录，对评测只是多余开销与不确定性）。
//
// 抄哪里：evals/tasks/coding.ts（红→绿型断言，最容易改）、evals/tasks/data.ts（数值/文件型断言）。

import type { EvalTask } from "../../../evals/types.js";

// TODO：把下面这个例子取消注释、改成你自己的任务，凑够 5 个
//
// const exampleTask: EvalTask = {
//   id: "custom-example",
//   title: "一句话说清这个任务在考什么",
//   category: "custom",
//   fixtureDir: "custom-example", // 对应 evals/fixtures/custom-example/
//   prompts: ["喂给 Agent 的指令。最后单独一行按 `ANSWER: <值>` 的格式给出结论。"],
//   // verifyCommand: "node verify.js", // 需要「fixture 自带测试红转绿」时才填
//   assert: (ctx) => {
//     const hit = /ANSWER\s*[:：]\s*42/.test(ctx.answers.join("\n"));
//     return hit ? { pass: true, detail: "答案正确" } : { pass: false, detail: "答案不对或没按格式输出" };
//   },
// };

/** 毕业项目的评测任务。目标：5 个任务，成功率 ≥ 80% */
export const templateEvalTasks: EvalTask[] = [
  // exampleTask,
];
