// extensions.ts —— 极简扩展 API（第 03 章新增，内核的最后一块拼图）
//
// 本章之后内核冻结：进阶篇每一章的能力（记忆、上下文压缩、权限、subagent、MCP、trace）
// 都只能从这里的三个注册口长出来，kernel/ 下的文件不再改动。三个注册口对应扩展
// 影响 Agent 的三种方式：
//   registerTool    —— 给模型新的「手」（本章 file-tools；第 07 章 subagent、第 08 章 MCP）；
//   registerHook    —— 在 agent loop 的五个固定切点观察或干预（第 04/05/06/09 章）；
//   registerCommand —— 给用户新的 REPL 命令（/help 等；纯 Harness 侧，不经过模型）。
//
// 设计权衡：hook 切点宁缺毋滥——每多一个切点，内核行为就多一分不可预测。
// 下面五个切点是「后续所有章节都能零内核改动实现」的最小集合，推导过程见第 03 章正文。

import type { ChatMessage, LLMResponse, ToolDef } from "./llm.js";
import { registerTool } from "./tools.js";

// ---------- hook：agent loop 上的五个固定切点 ----------

/** 一次工具调用的描述：before_tool / after_tool 钩子的入参 */
export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
}

/** before_tool 钩子的裁决。不返回（undefined）视同放行且不改入参 */
export type ToolDecision =
  | { action: "allow"; input?: Record<string, unknown> } // 放行，可选改写入参
  | { action: "deny"; reason: string }; // 拦截，reason 会按「错误转字符串」惯例回给模型

/** 五个切点各自的钩子函数签名。全部允许返回 Promise：确认弹窗、落盘、网络请求都可能是异步的。
 *
 *  钩子抛异常时的语义（内核冻结后的稳定承诺，按切点性质区别对待）：
 *  - session_start / before_request：异常上抛、终止本次 run——此刻对话历史仍是自洽的，用户可安全重试；
 *  - before_tool：异常按「拒绝本次调用」处理——绝不能让 tool_use 悬空没有 tool_result，那会报废整个会话；
 *  - after_response / after_tool：纯观测切点，异常只打印警告、循环继续——观测者无权搞垮被观测的系统 */
export interface HookHandlers {
  /** 会话开始（Agent 首次 run 前）执行一次：返回的文本会追加进 system prompt——第 04 章记忆（AGENT.md 注入）的落点 */
  session_start: () => string | void | Promise<string | void>;
  /** 每次请求模型前：返回新数组则**替换**对话历史。注意是替换持久状态而非发送副本——第 05 章上下文压缩的落点 */
  before_request: (messages: ChatMessage[]) => ChatMessage[] | void | Promise<ChatMessage[] | void>;
  /** 每次模型响应后：纯观测，不影响循环——第 09 章 trace 的落点之一 */
  after_response: (res: LLMResponse) => void | Promise<void>;
  /** 每次工具执行前：可拦截调用或改写入参——第 06 章权限确认的落点 */
  before_tool: (call: ToolCall) => ToolDecision | void | Promise<ToolDecision | void>;
  /** 每次工具执行后：纯观测，拿到的是实际执行的入参与结果（调用被拦截时工具并未执行，
   *  output 为拦截错误文案）——第 09 章 trace 的落点之一 */
  after_tool: (call: ToolCall & { output: string }) => void | Promise<void>;
}

export type HookPoint = keyof HookHandlers;

/** 各切点的钩子列表，按注册先后顺序执行。source 记录钩子来自哪个扩展——出错时要能报出「谁干的」 */
const hooks: { [P in HookPoint]: Array<{ source: string; fn: HookHandlers[P] }> } = {
  session_start: [],
  before_request: [],
  after_response: [],
  before_tool: [],
  after_tool: [],
};

/** 观测型钩子出错只警告、不中断循环 */
function warnHookError(point: HookPoint, source: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[hook 警告] 扩展 "${source}" 的 ${point} 钩子执行出错（已忽略，继续运行）：${msg}`);
}

// ---------- 内核调用侧：agent.ts 在循环的固定位置调用下面五个函数 ----------

/** 依次执行 session_start 钩子，把各扩展贡献的片段追加到基础 system prompt 之后。
 *  钩子异常上抛（见 HookHandlers 的语义说明） */
export async function runSessionStart(baseSystem: string): Promise<string> {
  const parts = [baseSystem];
  for (const h of hooks.session_start) {
    const extra = await h.fn();
    if (extra) parts.push(extra);
  }
  return parts.join("\n\n");
}

/** 依次执行 before_request 钩子；每个钩子拿到的是前一个钩子改写后的结果（链式）。
 *  钩子异常上抛（见 HookHandlers 的语义说明） */
export async function runBeforeRequest(messages: ChatMessage[]): Promise<ChatMessage[]> {
  let current = messages;
  for (const h of hooks.before_request) {
    current = (await h.fn(current)) ?? current;
  }
  return current;
}

export async function runAfterResponse(res: LLMResponse): Promise<void> {
  for (const h of hooks.after_response) {
    try {
      await h.fn(res);
    } catch (err) {
      warnHookError("after_response", h.source, err);
    }
  }
}

/** 依次执行 before_tool 钩子：任何一个 deny 立即终止（一票否决）；入参改写逐个叠加；
 *  钩子自身抛异常按 deny 处理——宁可拒掉一次调用，也不能让 tool_use 悬空 */
export async function runBeforeTool(
  call: ToolCall,
): Promise<{ action: "allow"; input: Record<string, unknown> } | { action: "deny"; reason: string }> {
  let input = call.input;
  for (const h of hooks.before_tool) {
    let decision;
    try {
      decision = await h.fn({ name: call.name, input });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { action: "deny", reason: `hook 异常（扩展 "${h.source}"）：${msg}` };
    }
    if (!decision) continue;
    if (decision.action === "deny") return decision;
    if (decision.input) input = decision.input;
  }
  return { action: "allow", input };
}

export async function runAfterTool(call: ToolCall & { output: string }): Promise<void> {
  for (const h of hooks.after_tool) {
    try {
      await h.fn(call);
    } catch (err) {
      warnHookError("after_tool", h.source, err);
    }
  }
}

// ---------- command：REPL 命令注册表 ----------

/** 命令实现：入参是命令名之后的整段文本，返回的字符串会打印到终端 */
export type CommandRun = (args: string) => string | void | Promise<string | void>;

const commands = new Map<string, { run: CommandRun; description: string }>();

export function registerCommand(name: string, run: CommandRun, description = ""): void {
  if (commands.has(name)) throw new Error(`命令 "/${name}" 已注册，不允许重名`);
  commands.set(name, { run, description });
}

/** 已注册命令清单（/help 用） */
export function listCommands(): Array<{ name: string; description: string }> {
  return [...commands.entries()].map(([name, c]) => ({ name, description: c.description }));
}

/** 执行一条 REPL 命令。未知命令、执行出错都返回提示字符串——与工具的错误惯例一致 */
export async function runCommand(name: string, args: string): Promise<string> {
  const cmd = commands.get(name);
  if (!cmd) {
    const known = [...commands.keys()].map((n) => `/${n}`).join("、");
    return `未知命令 /${name}（可用命令：${known || "无"}）`;
  }
  try {
    return (await cmd.run(args)) ?? "";
  } catch (err) {
    return `命令 /${name} 执行出错：${err instanceof Error ? err.message : String(err)}`;
  }
}

// ---------- ExtensionAPI 与扩展加载器 ----------

/** 扩展能拿到的全部能力——刻意小：三个注册口，没有别的。
 *  内核冻结后，这个接口就是内核与外界的全部契约 */
export interface ExtensionAPI {
  registerTool(def: ToolDef, run: (input: Record<string, unknown>) => Promise<string>): void;
  registerHook<P extends HookPoint>(point: P, fn: HookHandlers[P]): void;
  registerCommand(name: string, run: CommandRun, description?: string): void;
}

/** 一个扩展 = 名字 + 注册函数。register 允许 async——第 08 章 MCP 要先连上服务器才知道有哪些工具可注册 */
export interface Extension {
  name: string;
  register(api: ExtensionAPI): void | Promise<void>;
}

/** 为一个扩展生成注册接口。按扩展生成而非全局共享，是为了给每个钩子记下来源（source）——
 *  钩子出错时的警告与拒绝理由都要能报出「谁干的」 */
function makeAPI(source: string): ExtensionAPI {
  return {
    registerTool: (def, run) => registerTool({ def, run }),
    registerHook: (point, fn) => {
      hooks[point].push({ source, fn });
    },
    registerCommand,
  };
}

/** 按顺序加载扩展，返回已加载的扩展名列表。注册失败直接抛出——
 *  这是启动期的配置错误，应当尽早炸出来；与运行期「错误转字符串」是两回事 */
export async function loadExtensions(extensions: Extension[]): Promise<string[]> {
  for (const ext of extensions) {
    try {
      await ext.register(makeAPI(ext.name));
    } catch (err) {
      throw new Error(`扩展 "${ext.name}" 注册失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return extensions.map((e) => e.name);
}
