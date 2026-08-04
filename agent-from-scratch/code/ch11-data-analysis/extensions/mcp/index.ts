// extensions/mcp/index.ts —— MCP 与外部集成（第 08 章新增）
//
// 内核冻结后第五个纯扩展能力（继 ch04 memory、ch05 context、ch06 permissions、
// ch07 subagent 之后），同样零内核改动——但本章的注册方式和前几章有一处本质不同：
// 前几章的工具（write_file、write_todos……）都是「写代码时手写注册」的，工具名、
// description、参数 schema 在源码里写死；本章的工具是「运行时动态发现」的——
// 我们不知道、也不需要提前知道 filesystem server 到底暴露了哪些工具，全靠
// client.listTools() 在连接建立后现取一份清单，再逐个转成本地 ToolDef 注册进
// kernel/tools.ts 的注册表。这正是「生态接入」区别于「手写扩展」的关键：前者的
// 工具集合在编译期就已确定，后者在连接的那一刻才知道。
//
// kernel/extensions.ts 的 Extension.register 允许返回 Promise 不是巧合——那条注释
// 明确写着「第 08 章 MCP 要先连上服务器才知道有哪些工具可注册」，本章正是兑现这个伏笔。
//
// 命名冲突（真实踩到的坑，不是假想）：filesystem server 暴露的 read_file / write_file /
// edit_file 与 miniharness 已有的同名工具直接撞车——kernel 的 read_file、file-tools 的
// write_file / edit_file。kernel/tools.ts 的 registerTool 对重名工具直接抛错（「不允许
// 重名」），所以动态注册时必须先给远程工具改名。这里用 `mcp__<serverName>__<toolName>`
// 前缀（与 Claude Code 接入 MCP 工具时的命名约定一致），天然避免了这个冲突，模型也能
// 从工具名里看出「这是通过 MCP 连的 filesystem server 提供的能力，不是本地内置工具」。
//
// 自定义 hooks 的应用场景：before_tool / after_tool 这两个切点本章不裁决、只打标签——
// 给 MCP 来源的调用打上「远程」标记（区分它与本地工具调用），并计入 /mcp 命令能看到的
// 会话统计。真正的「允许/拒绝」裁决完全交给 ch06 permissions 扩展已经注册的 before_tool
// 钩子——两个扩展的钩子按注册顺序依次跑（main.ts 里 permissions 排在 mcp 前面），互不
// 覆盖、各管各的事，这正是 hook 机制「多个扩展独立观察/干预同一切点」的设计初衷。

import type { Extension, HookHandlers, ToolCall } from "../../kernel/extensions.js";
import type { ToolDef } from "../../kernel/llm.js";
import { closeAllMcpConnections, connectStdio, type McpConnection } from "./client.js";

export { closeAllMcpConnections } from "./client.js";

/** 一个要连接的 MCP server：command/args 是「怎么把它当子进程拉起来」，
 *  与 Claude Desktop 等客户端配置 MCP server 的字段是同一套东西 */
export interface McpServerSpec {
  /** 本地短名，用于工具改名前缀 mcp__<name>__<toolName> 与 /mcp 命令展示 */
  name: string;
  command: string;
  args?: string[];
  cwd?: string;
}

export interface McpExtensionOptions {
  servers: McpServerSpec[];
}

/** 远程工具名 → 本地注册名。双下划线分隔、serverName 夹在中间，
 *  是本章唯一的「协议之外」的自定义规则——纯粹为了解决命名冲突 */
function localToolName(serverName: string, remoteToolName: string): string {
  return `mcp__${serverName}__${remoteToolName}`;
}

/** MCP 协议里一次 tools/call 的返回内容是多模态块数组（text/image/audio/resource…）。
 *  本章连接的 filesystem server 只产出 text 块，但工具结果终归要压成 miniharness
 *  「一律返回字符串」的约定——遇到非文本块如实告知，而不是静默丢弃看不见的信息 */
function renderMcpContent(content: Array<{ type: string; text?: string }>): string {
  const parts = content.map((block) =>
    block.type === "text" ? (block.text ?? "") : `[MCP 返回了本章未处理的内容块类型：${block.type}]`,
  );
  return parts.join("\n");
}

/** 工厂函数：main.ts 显式调用并传入要连接的 server 列表。没有默认导出——道理同
 *  ch06 permissions、ch07 subagent：连接信息（要连哪个 server、怎么拉起它）天生
 *  是外部输入，没有哪种默认值对所有场景都合适 */
export function createMcpExtension(options: McpExtensionOptions): Extension {
  // 本地工具名 -> 远程连接与原始工具名。register() 建立连接、发现工具后填入，
  // runMcpTool 转发调用时按本地名查表
  const registry = new Map<string, { conn: McpConnection; remoteName: string }>();
  // /mcp 命令与 after_tool 钩子共用的会话统计，同 permissions/context 等扩展同款设计取舍：
  // 状态是模块闭包变量，一个进程服务一个 REPL 会话足够用
  const connected: Array<{ spec: McpServerSpec; toolCount: number }> = [];
  const stats = { mcpCalls: 0, localCalls: 0 };

  async function runMcpTool(localName: string, input: Record<string, unknown>): Promise<string> {
    const entry = registry.get(localName);
    if (!entry) return `错误：未知的 MCP 工具 "${localName}"`;
    // 这一行就是「转发成真实 tools/call 请求」——SDK 把序列化、发送、等待响应、
    // 反序列化全部封装好了，我们只传 name + arguments、只取 content 字段
    const result = await entry.conn.client.callTool({ name: entry.remoteName, arguments: input });
    const text = renderMcpContent(result.content as Array<{ type: string; text?: string }>);
    return result.isError ? `MCP 工具执行出错：${text}` : text;
  }

  const beforeTool: HookHandlers["before_tool"] = (call: ToolCall) => {
    const entry = registry.get(call.name);
    if (entry) console.log(`\x1b[35m  ⇄ [MCP] 转发调用：${call.name} → ${entry.remoteName}\x1b[0m`);
  };

  const afterTool: HookHandlers["after_tool"] = (call) => {
    if (registry.has(call.name)) stats.mcpCalls += 1;
    else stats.localCalls += 1;
  };

  function showMcpStatus(): string {
    if (connected.length === 0) return "（未连接任何 MCP server）";
    const lines = connected.map(
      (c) => `- ${c.spec.name}：已注册 ${c.toolCount} 个工具（${c.spec.command} ${(c.spec.args ?? []).join(" ")}）`,
    );
    lines.push("", `本会话工具调用统计：MCP 远程 ${stats.mcpCalls} 次、本地 ${stats.localCalls} 次`);
    return ["已连接的 MCP server：", ...lines].join("\n");
  }

  return {
    name: "mcp",
    async register(api) {
      for (const spec of options.servers) {
        let conn: McpConnection;
        try {
          conn = await connectStdio({ serverName: spec.name, command: spec.command, args: spec.args, cwd: spec.cwd });
        } catch (err) {
          // 连接阶段失败（进程起不来、握手超时……）：这是启动期配置错误，按内核约定
          // 直接抛出，由 loadExtensions/main.ts 转成不带堆栈的清晰中文提示后退出
          throw new Error(
            `连接 MCP server "${spec.name}" 失败：${err instanceof Error ? err.message : String(err)}\n` +
              `请检查：1) Node.js/npx 是否可用；2) 依赖是否已 npm install` +
              `（本章 devDependency 已包含 @modelcontextprotocol/server-filesystem，正常情况下 npx ` +
              `会直接使用本地已安装版本，无需联网）；3) command/args 指向的目录是否存在。`,
          );
        }

        try {
          const { tools } = await conn.client.listTools();
          for (const t of tools) {
            const localName = localToolName(spec.name, t.name);
            const def: ToolDef = {
              name: localName,
              description: `[MCP · ${spec.name}] ${t.description ?? "（该 MCP 工具未提供描述）"}`,
              input_schema: t.inputSchema as Record<string, unknown>,
            };
            registry.set(localName, { conn, remoteName: t.name });
            api.registerTool(def, (input) => runMcpTool(localName, input));
          }
          connected.push({ spec, toolCount: tools.length });
          console.log(
            `\x1b[36m  ⇄ 已连接 MCP server "${spec.name}"，发现并动态注册 ${tools.length} 个工具` +
              `（前缀 mcp__${spec.name}__）\x1b[0m`,
          );
        } catch (err) {
          // 发现/注册阶段失败：连接已经建立，必须先关闭子进程再抛出，否则进程退出时
          // 会留下一个没人管的孤儿子进程
          await conn.close();
          throw new Error(
            `初始化 MCP server "${spec.name}" 的工具列表失败：${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      api.registerHook("before_tool", beforeTool);
      api.registerHook("after_tool", afterTool);
      api.registerCommand("mcp", showMcpStatus, "查看已连接的 MCP server 与工具调用统计（区分本地/MCP 远程）");
    },
  };
}
