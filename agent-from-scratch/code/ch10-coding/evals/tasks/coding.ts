// evals/tasks/coding.ts —— 代码编程类评测任务（第 10 章 · 方向一新增）
//
// 这是与 ch09 的三类任务（qa/modify/behavior）呼应、专为 coding 方向新增的一类：任务的
// bug 刻意「症状在一个文件、根因在另一个文件」——症状表现在被测函数上，真正写错的却是它
// 依赖的另一个模块。这逼着 Agent 先用 grep/glob 顺着符号名跨文件定位，再动手修，最后靠
// fixture 自带的 verify.js 判红→绿。判分仍然机判优先、完全确定（红→绿），grep/glob 是否
// 真的用上则记进 detail 供人核对，不作为通过与否的硬条件（避免因模型偶尔改用 read_file
// 直接定位而误判失败）。
//
// 注意：跑这一类任务时，evals/runner/harness.ts 会额外加载 code-search 与 verify-loop
// 两个方向扩展（其余类别不加载），这样 grep/glob/run_checks 才在评测里可用。

import type { AssertOutcome, EvalTask, RunContext, VerifyResult } from "../types.js";

/** coding 任务的断言：核心是 verify.js 红→绿；附带报告本次是否用到了 grep/glob 检索 */
function codingAssert(label: string) {
  return (ctx: RunContext, pre?: VerifyResult, post?: VerifyResult): AssertOutcome => {
    if (!pre || !post) return { pass: false, detail: "缺少 verify 前后置结果（跑分器内部错误，请检查 verifyCommand 配置）" };
    if (pre.exitCode === 0) {
      return { pass: false, detail: `fixture 基线不是「红」：agent 执行前 verify.js 就已通过，${label} 的 bug 设计有误` };
    }
    if (post.exitCode !== 0) {
      const firstLine = (post.stderr || post.stdout).split("\n").find((l) => l.trim() !== "") ?? "(无输出)";
      return { pass: false, detail: `agent 执行后 verify.js 仍未通过（exitCode=${post.exitCode}）：${firstLine}` };
    }
    const usedSearch = ctx.trace.toolCalls.some((t) => (t.name === "grep" || t.name === "glob") && t.success);
    const note = usedSearch ? "，并用 grep/glob 跨文件定位了根因" : "（本次未用 grep/glob，靠直接读文件定位）";
    return { pass: true, detail: `${label}：verify.js 由红转绿（exitCode ${pre.exitCode} → 0）${note}` };
  };
}

export const codingTasks: EvalTask[] = [
  {
    id: "coding-grep-pad",
    title: "grep 定位并修复跨文件的补零 bug",
    category: "coding",
    fixtureDir: "coding-grep-pad",
    prompts: [
      "verify.js 目前会失败。请先用 grep 在项目里定位 pad2 函数的定义位置，再修复它的 bug" +
        "（它应当把个位数补零成两位，例如 5 应格式化为 \"05\"），让 verify.js 测试通过。不要修改 verify.js。",
    ],
    verifyCommand: "node verify.js",
    assert: codingAssert("coding-grep-pad"),
  },
  {
    id: "coding-grep-rate",
    title: "grep 定位并修复写错的换算常量",
    category: "coding",
    fixtureDir: "coding-grep-rate",
    prompts: [
      "verify.js 目前会失败：美元换算成美分的结果不对。请用 grep 顺着 CENTS_PER_DOLLAR 这个常量" +
        "找到它的定义位置，修正它的值，让 verify.js 测试通过。不要修改 verify.js。",
    ],
    verifyCommand: "node verify.js",
    assert: codingAssert("coding-grep-rate"),
  },
];
