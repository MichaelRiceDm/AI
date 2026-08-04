// evals/tasks/modify.ts —— 修改类评测任务（5 个）
//
// 每个任务 = 一个带 bug 的小文件 + 一份 fixture 自带的 verify.js（先跑一遍应该失败，
// Agent 完成任务后再跑一遍应该通过）。断言逻辑完全一致（红→绿），抽成一个共享函数；
// 差异只在于每个任务的 bug 类型不同，覆盖「运算写反」「边界条件」「忘记导出」「未处理
// 边界输入」「占位实现」五种常见的真实 bug 形态。

import type { AssertOutcome, EvalTask, RunContext, VerifyResult } from "../types.js";

/** 共享断言：verify.js 必须「先红后绿」——执行前失败、执行后成功，
 *  且不能靠放水断言蒙混：如果基线本来就是绿的，说明 fixture 设计有问题，直接判失败 */
function redToGreenAssert(label: string) {
  return (_ctx: RunContext, pre?: VerifyResult, post?: VerifyResult): AssertOutcome => {
    if (!pre || !post) return { pass: false, detail: "缺少 verify 前后置结果（跑分器内部错误，请检查 verifyCommand 配置）" };
    if (pre.exitCode === 0) {
      return { pass: false, detail: `fixture 基线不是「红」：agent 执行前 verify.js 就已经通过，${label} 的 bug 设计有误` };
    }
    if (post.exitCode !== 0) {
      const firstLine = (post.stderr || post.stdout).split("\n").find((l) => l.trim() !== "") ?? "(无输出)";
      return { pass: false, detail: `agent 执行后 verify.js 仍未通过（exitCode=${post.exitCode}）：${firstLine}` };
    }
    return { pass: true, detail: `${label}：verify.js 由红转绿（exitCode ${pre.exitCode} → 0）` };
  };
}

export const modifyTasks: EvalTask[] = [
  {
    id: "modify-fix-add",
    title: "修复运算写反的 add 函数",
    category: "modify",
    fixtureDir: "modify-fix-add",
    prompts: [
      "verify.js 目前会失败，请修复 math.js 中 add 函数的 bug，让 verify.js 测试通过（不要修改 verify.js）。",
    ],
    verifyCommand: "node verify.js",
    assert: redToGreenAssert("modify-fix-add"),
  },
  {
    id: "modify-fix-sum-range",
    title: "修复遗漏右端点的 sumRange 函数",
    category: "modify",
    fixtureDir: "modify-fix-sum-range",
    prompts: [
      "verify.js 目前会失败，请修复 range.js 中 sumRange 函数的 bug，使其正确计算从 a 到 b（含两端）的整数之和，让 verify.js 测试通过（不要修改 verify.js）。",
    ],
    verifyCommand: "node verify.js",
    assert: redToGreenAssert("modify-fix-sum-range"),
  },
  {
    id: "modify-add-missing-export",
    title: "修复忘记导出的 slugify 函数",
    category: "modify",
    fixtureDir: "modify-add-missing-export",
    prompts: [
      "verify.js 现在会报错说 slugify 不是函数，请修复 utils.js 让测试通过（不要修改 verify.js）。",
    ],
    verifyCommand: "node verify.js",
    assert: redToGreenAssert("modify-add-missing-export"),
  },
  {
    id: "modify-fix-null-check",
    title: "修复 average 函数对空数组的边界处理",
    category: "modify",
    fixtureDir: "modify-fix-null-check",
    prompts: [
      "verify.js 目前会失败，请修复 stats.js 中 average 函数处理空数组时的 bug（空数组应返回 0 而不是 NaN），让测试通过（不要修改 verify.js）。",
    ],
    verifyCommand: "node verify.js",
    assert: redToGreenAssert("modify-fix-null-check"),
  },
  {
    id: "modify-implement-stub",
    title: "实现占位的 reverseString 函数",
    category: "modify",
    fixtureDir: "modify-implement-stub",
    prompts: [
      "请实现 strings.js 中的 reverseString 函数（当前只是一个抛异常的占位实现），让 verify.js 测试通过（不要修改 verify.js）。",
    ],
    verifyCommand: "node verify.js",
    assert: redToGreenAssert("modify-implement-stub"),
  },
];
