// directions/coding/index.ts —— 方向一（代码编程专精）的方向包清单（第 12 章新增）
//
// ch10 里这些内容散在 directions/coding/main.ts 中间：权限规则表是入口里的一个常量、
// VERIFY_MODE 是入口里的一个函数、扩展装配是入口里 loadExtensions 的一段数组字面量。
// 统稿版把它们**原样搬到这里**，装进一个 DirectionPack——方向包从此是「一份可以被任何
// 入口读取的清单」，而不是「一个只能自己跑的程序」。
//
// 这个文件几乎没有新逻辑，它的价值全在**边界**：读一遍它，就知道「代码编程方向」这件
// 产品到底由哪些零件构成，以及它对宿主提出了哪些要求（三个扩展、两节 prompt、两条权限
// 规则）。ch10 那个 main.ts 里，这些信息是和 REPL 循环、退出收尾混在一起的。

import type { PolicyRule } from "../../extensions/permissions/index.js";
import type { DirectionPack } from "../types.js";
import codeSearch from "./code-search/index.js";
import projectContext from "./project-context/index.js";
import { createVerifyLoopExtension, type VerifyMode } from "./verify-loop/index.js";
import { CODING_PROMPT_SECTIONS } from "./prompt.js";

/** 方向专用的权限规则（与 ch10 逐字一致）：在通用 defaultPolicy 之前，为三个方向工具补几条。
 *  grep/glob 是纯只读检索，直接放行；run_checks 只跑项目 package.json 里**自己声明**的
 *  校验脚本（typecheck/test/lint），是编程 Agent 的日常动作，也放行——注意这里的信任
 *  假设：run_checks 会执行项目 scripts 里写着的任意命令，因此它「安全」的前提是「你信任
 *  当前项目的 package.json」。其余工具仍走原有的确认/拦截逻辑 */
const codingPolicy: PolicyRule[] = [
  { verdict: "allow", tools: ["grep", "glob"], reason: "代码检索工具，纯只读，直接放行" },
  { verdict: "allow", tools: ["run_checks"], reason: "只运行项目自己声明的校验脚本，编程 Agent 的日常自查动作，直接放行" },
];

/** 验证循环走哪条路：环境变量 VERIFY_MODE = tool | hook | both，默认 tool（与 ch10 一致）。
 *  正文对比讲两条路时，用它一键切换（见 verify-loop/index.ts）。
 *
 *  【一处要说明的例外】下面的 pack 在**模块导入那一刻**就调用了它一次（`createVerifyLoopExtension`
 *  要在构造扩展时定下走哪条路）。所以严格说，本方向包不是一份「纯数据」清单——它在导入期
 *  读了一个环境变量。这不影响可组合性（读环境变量没有副作用，也不碰任何全局注册表），
 *  但代价是**改 `process.env.VERIFY_MODE` 必须早于 import**，运行中途改它不生效。
 *  这与 ch05 的 context 扩展在模块加载时读 `CONTEXT_TOKEN_THRESHOLD` 是同一种取舍，
 *  评测跑分器为此专门用了动态 import（见 evals/runner/harness.ts 的注释）。 */
function readVerifyMode(): VerifyMode {
  const m = process.env.VERIFY_MODE;
  return m === "hook" || m === "both" ? m : "tool";
}

const codingPack: DirectionPack = {
  name: "coding",
  description: "代码编程专精：grep/glob 代码检索、run_checks 验证循环、项目画像与 /init",
  // 顺序即注册顺序。verify-loop 用工厂创建：「走哪条路」是产品决策，没有对所有场景都对的默认值
  extensions: [codeSearch, createVerifyLoopExtension({ mode: readVerifyMode() }), projectContext],
  promptSections: CODING_PROMPT_SECTIONS,
  policy: codingPolicy,
  banner: () => [`验证循环模式：${readVerifyMode()}（VERIFY_MODE 可切换 tool/hook/both）`],
};

export default codingPack;
