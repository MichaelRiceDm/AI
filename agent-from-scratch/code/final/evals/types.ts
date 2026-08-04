// evals/types.ts —— 评测任务的类型约定（第 09 章新增）
//
// evals/ 不是一个通过 registerExtension 注册的扩展——它是独立于 kernel/、extensions/
// 之外的一套评测脚本 + fixture 数据（D16），只是恰好也需要引用 kernel/extensions 的
// 类型来描述「跑完一个任务后能看到什么」。这个文件只定义类型，不含任何执行逻辑。

import type { TraceRecord, TraceTotals } from "../extensions/trace/index.js";

// 统稿版把两个方向章各自的类别并入同一个联合类型：coding 来自 ch10、data 来自 ch11。
// custom 是给毕业项目预留的——学员自建方向包的评测任务用它（见 directions/_template/evals/tasks.ts）
export type TaskCategory = "qa" | "modify" | "behavior" | "coding" | "data" | "custom";

/** 跑一次 fixture 自带验证脚本的结果，供「修改类」任务判断红/绿 */
export interface VerifyResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** 一次任务运行结束后，断言函数能看到的全部信息。刻意只暴露「机判用得上」的东西，
 *  不暴露 Agent 实例本身——断言不应该有能力反过来操纵还在跑的会话 */
export interface RunContext {
  /** 本次任务运行的隔离临时工作目录（fixture 的副本），断言可以直接读取里面的文件 */
  tempDir: string;
  /** agent.run() 每一轮的返回文本，按 task.prompts 顺序一一对应 */
  answers: string[];
  /** 本次运行的完整执行轨迹快照（extensions/trace），可观测性能力在评测里的落点 */
  trace: TraceRecord;
  /** 本次运行里 permissions 确认渠道被调用的次数——评测专用探针（见 runner/harness.ts
   *  的 evalConfirm），不影响真实的确认/拒绝逻辑，只用来验证「确认真的被触发了」 */
  confirmCount: number;
  /** 跑完全部 prompts 后，几个只读 REPL 命令（/context、/permissions）的输出快照。
   *  通用探针：想检查某个扩展的内部状态时直接读这里，不需要为每个新断言单独加字段 */
  commandOutputs: Record<string, string>;
  /** fixture 复制完成、agent 开始跑之前 / 全部 prompts 跑完之后的目录文件快照（相对
   *  路径列表）。通用探针：想验证「有没有意外产生/修改文件」时用它做前后对比 */
  filesBefore: string[];
  filesAfter: string[];
}

export interface AssertOutcome {
  pass: boolean;
  /** 一句话说明：为什么通过/不通过，跑分器会原样打印出来 */
  detail: string;
}

export interface EvalTask {
  id: string;
  title: string;
  category: TaskCategory;
  /** 相对 evals/fixtures 的目录名 */
  fixtureDir: string;
  /** 依次喂给 agent 的用户输入；多数任务只有一条，行为类任务可能需要更完整的指令 */
  prompts: string[];
  /** 任务开始前注入的环境变量覆盖（目前只有上下文压缩行为任务用它调低压缩阈值） */
  env?: Record<string, string>;
  /** 「修改类」任务的验证命令（相对 tempDir 执行），跑分器会在 agent 执行前后各跑一次，
   *  断言红→绿；「问答类」「行为类」任务不设置这一项 */
  verifyCommand?: string;
  assert(ctx: RunContext, pre?: VerifyResult, post?: VerifyResult): AssertOutcome | Promise<AssertOutcome>;
}

export interface TaskResult {
  id: string;
  title: string;
  category: TaskCategory;
  pass: boolean;
  detail: string;
  durationMs: number;
  tempDir: string;
  totals: TraceTotals;
}
