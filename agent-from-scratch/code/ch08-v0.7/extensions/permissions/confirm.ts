// extensions/permissions/confirm.ts —— 可插拔的确认策略（第 06 章新增）
//
// 「要不要问人」是 policy.ts 的职责；「怎么问、怎么解读回答」是这里的职责——
// 两者分离，是为了让确认渠道可以随意替换（换成 Web 弹窗、IM 审批消息、CI 环境里
// 直接读一个环境变量……），policy.ts 一个字都不用改，本章 README 会用这一点举例。
//
// 默认实现是最朴素的 CLI 交互：读一行 stdin，"y"/"yes"（不分大小写）视为同意，
// 其余任何输入——包括空字符串、输入流已关闭——一律视为拒绝。这不是偷懒：
// 确认机制存在的意义就是「default deny」，模棱两可时绝不能放行。

import type * as readline from "node:readline/promises";
import type { ToolCall } from "../../kernel/extensions.js";

/** 确认函数：给定一次工具调用与需要确认的理由，异步返回是否批准。
 *  异步是必须的——CLI 交互要等人敲键盘，换成 Web 弹窗、IM 审批同样是异步的 */
export type ConfirmFn = (call: ToolCall, reason: string) => Promise<boolean>;

/** 基于已有 readline 接口构造 CLI 确认函数。
 *
 *  这里刻意要求调用方传入一个已存在的 readline.Interface（main.ts 会传自己那个
 *  用于读用户输入的实例），而不是自己每次都新开一个——同一个进程里对同一个
 *  stdin 同时打开两个 readline 接口会互相抢行，谁都读不完整一行，这是本章最容易
 *  踩的坑之一。确认提示与主循环的输入提示共用同一条"队列"，天然不会冲突：
 *  agent.run() 执行期间主循环的 rl.question 早已 resolve，不会有并发读取 */
export function createCliConfirm(rl: readline.Interface): ConfirmFn {
  return async (call, reason) => {
    console.log(`\x1b[33m  ⚠ 需要确认：${call.name} ${JSON.stringify(call.input)}\x1b[0m`);
    console.log(`\x1b[33m    原因：${reason}\x1b[0m`);
    let answer: string;
    try {
      answer = await rl.question("    是否允许？(y/N) > ");
    } catch {
      return false; // 输入流已关闭（Ctrl+C / Ctrl+D）：安全兜底，视为拒绝
    }
    return ["y", "yes"].includes(answer.trim().toLowerCase());
  };
}
