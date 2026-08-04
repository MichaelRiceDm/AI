// line-reader.ts —— 输入行队列（第 12 章新增，用来修掉一个历史欠账）
//
// 【欠账是什么】ch06~ch11 的快照里，`echo "…" | npm start` 这种**管道驱动跑不通**：
// Agent 打完启动横幅就退出，主循环第一次读取直接拿到「readline was closed」。
//
// 【根因】ch06 起，为了让权限确认与主循环复用同一个 readline 实例（同一个 stdin 上开两个
// 接口会互相抢行），readline 的创建时机被提到了扩展加载之前。交互式毫无问题，但**非 TTY
// 的 readline 在创建那一刻就开始消费 stdin**——那时程序还在 await 建 provider、连 MCP，
// 没有任何人在等这些行，它们被读出来、无人认领、直接丢弃；随后 stdin 的 end 事件把接口
// 关掉，主循环才开始读，只能拿到一个已经关闭的接口。
//
// 【试过但不管用的修法】创建后立刻 `rl.pause()`。实测它只能救回第一行——第一次 question()
// 会 resume，一次性涌进来的后续行照样在无人等待时被丢掉，然后进程挂死在一个永不 settle 的
// Promise 上（Node 会警告 "Detected unsettled top-level await"）。
//
// 【真正的修法】根因不是「读得太早」，而是「**读出来的东西没人接**」。所以给它一个接的
// 地方：创建 readline 的同一刻就挂上 line 监听，把行排进队列，读取端从队列取。
// 顺带解决了另一半问题——**权限确认也从这个队列取行**，于是 `printf '任务\ny\n' | npm start`
// 里那个 y 能正确喂进确认提示。ch06 说过确认渠道是可插拔的（ConfirmFn），这就是那句话的
// 一次兑现：extensions/permissions/ 一字未改，只是本入口没有用它自带的 createCliConfirm。
//
// 【已知前提：ask 必须串行调用】下面的 waiting 是**单个槽位**，不是队列。这在本入口成立
// ——REPL 主循环与权限确认永远不会同时在等一行（agent.run() 执行期间主循环那次 ask 早已
// resolve；确认发生时主循环正 await 在 agent.run() 里）。但如果你在自建方向包里从 hook 或
// 工具中**并发**调用 ask，第二个调用会覆盖掉第一个的 resolver，被覆盖的那个 Promise 永远
// 不会 settle——恰好就是本文件开头描述的那种挂死。真要并发，把 waiting 换成一个数组、
// 按先进先出派发即可。这里保持单槽是有意的：**教学代码只承担它真正需要承担的复杂度**，
// 但前提要写明白，而不是让你自己去撞。

import type * as readline from "node:readline/promises";

/** 读一行。输入流已结束时返回 null——调用方据此结束 REPL 循环，或（在权限确认里）视为拒绝 */
export type AskFn = (prompt: string) => Promise<string | null>;

export function createLineReader(rl: readline.Interface): AskFn {
  const queue: string[] = [];
  let waiting: ((line: string | null) => void) | null = null;
  let ended = false;

  const deliver = (line: string | null): void => {
    const resolve = waiting;
    waiting = null;
    resolve?.(line);
  };
  // 这两个监听必须在 readline 创建后**立刻**挂上，中间不能有任何 await，否则又会漏行
  rl.on("line", (line: string) => (waiting ? deliver(line) : queue.push(line)));
  rl.on("close", () => {
    ended = true;
    deliver(null); // 输入结束：叫醒可能正在等待的读取方
  });

  return async function ask(prompt: string): Promise<string | null> {
    const queued = queue.shift();
    if (queued !== undefined) {
      // 非交互（管道）模式下 readline 不会回显输入，这里补上，运行记录才读得懂；
      // 交互终端下用户敲的字符 readline 已经回显过，只补一个提示符
      process.stdout.write(rl.terminal ? prompt : `${prompt}${queued}\n`);
      return queued;
    }
    if (ended) return null;
    rl.setPrompt(prompt);
    rl.prompt(); // 交给 readline 打印提示符：终端下的行编辑与光标位置才是对的
    const line = await new Promise<string | null>((resolve) => {
      waiting = resolve;
    });
    if (line !== null && !rl.terminal) process.stdout.write(`${line}\n`);
    return line;
  };
}
