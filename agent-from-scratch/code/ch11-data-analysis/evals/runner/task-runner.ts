// evals/runner/task-runner.ts —— 子进程入口：跑一个任务，把结果 JSON 打到 stdout（第 09 章新增）
//
// 为什么每个任务各起一个独立子进程，而不是在同一个 Node 进程里循环跑完全部任务：
// kernel/tools.ts 的工具注册表、kernel/extensions.ts 的 hook 数组都是模块级单例，
// loadExtensions() 对工具/命令重名会直接抛错（「不允许重名」）——这是内核故意的设计
// （宁可启动即失败），意味着「一个进程里连续跑 14 个任务」根本行不通：第二个任务
// 加载扩展时就会撞上第一个任务已经注册过的同名工具。每个任务独立起一个 tsx 子进程，
// 天然获得一份全新的模块状态，这也更贴近「真实跑一次 miniharness」的体验。
//
// 子进程与父进程（evals/run.ts）之间用一行打了特殊前缀的 JSON 通信：agent 运行期间
// 终端会打印大量正常的提示行（工具调用、确认提示、trace 落盘……），父进程只挑
// 带 RESULT_MARKER 前缀的那一行解析，其余原样透传（--verbose 时）或丢弃。

import { ALL_TASKS } from "../tasks/index.js";
import type { TaskResult } from "../types.js";
import { runEvalTask } from "./harness.js";
import { RESULT_MARKER } from "./protocol.js";

async function main(): Promise<void> {
  const taskId = process.argv[2];
  const task = ALL_TASKS.find((t) => t.id === taskId);
  if (!task) {
    console.error(`未知任务 id："${taskId}"（可用：${ALL_TASKS.map((t) => t.id).join(", ")}）`);
    process.exitCode = 1;
    return;
  }

  try {
    const result = await runEvalTask(task);
    console.log(`${RESULT_MARKER}${JSON.stringify(result)}`);
    if (!result.pass) process.exitCode = 1;
  } catch (err) {
    // 运行过程中的异常（缺 API key、网络失败、fixture 配置错误……）同样包成一份
    // TaskResult 打出去，而不是让子进程崩溃、父进程拿到解析不出结果的空输出——
    // 与内核「工具执行异常转字符串返回」是同一种「让失败可读」的取舍
    const result: TaskResult = {
      id: task.id,
      title: task.title,
      category: task.category,
      pass: false,
      detail: `运行异常：${err instanceof Error ? err.message : String(err)}`,
      durationMs: 0,
      tempDir: "",
      totals: { turnCount: 0, toolCallCount: 0, toolFailureCount: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
    };
    console.log(`${RESULT_MARKER}${JSON.stringify(result)}`);
    process.exitCode = 1;
  }
}

void main();
