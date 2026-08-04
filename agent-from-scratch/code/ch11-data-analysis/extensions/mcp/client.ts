// extensions/mcp/client.ts —— 对 MCP 官方 SDK Client 的生命周期封装（第 08 章新增）
//
// 「连接 → 协议握手 → tools/list → tools/call」这些 MCP 协议细节，官方
// @modelcontextprotocol/sdk 已经封装成了 Client + Transport 两个类，这个文件不重新
// 发明协议，只做一件本课程关心的事：管理连接的生命周期（建立、登记、统一关闭）。
//
// 这是全课程第一次、也是唯一一次直接依赖第三方 SDK——依赖引入的理由见 README「为什么
// 本章引入运行时依赖」一节。MCP 是外部标准协议（多家厂商共同维护的规范，不是本课程
// 发明的教学概念），手写实现整套 JSON-RPC 握手、能力协商、多种 transport 只是重复造轮子，
// 用官方 SDK 才是「真实、完整」地演示生态接入。

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

/** 一次真实建立的 MCP 连接。serverName 是本地起的短名（如 "filesystem"），
 *  用于工具改名前缀与 /mcp 命令展示——它不是协议的一部分，纯粹是 miniharness 侧的记账 */
export interface McpConnection {
  serverName: string;
  client: Client;
  close(): Promise<void>;
}

/** 用 stdio transport 连接一个 MCP server 所需的最小信息：command/args 就是「怎么把
 *  这个 server 当子进程拉起来」——与 Claude Desktop 等客户端配置 MCP server 时填写的
 *  字段是同一套东西，没有额外发明配置格式 */
export interface StdioServerSpec {
  serverName: string;
  command: string;
  args?: string[];
  cwd?: string;
}

/** 已建立连接的登记表：MCP server 是通过 stdio 拉起的真实子进程，不主动关闭会在
 *  进程退出后留下孤儿进程。closeAllMcpConnections 遍历这张表逐个关闭——与
 *  context/permissions 等扩展「状态是模块级闭包变量」同一种取舍，这里登记的是
 *  需要被清理的资源而非展示用的统计 */
const openConnections: McpConnection[] = [];

/** 建立一个 stdio 传输的 MCP 连接：拉起子进程、完成协议握手（Client.connect 内部
 *  自动完成 initialize 请求与能力协商）。握手失败（进程起不来、协议版本不兼容等）
 *  会抛出异常，交给调用方（extensions/mcp/index.ts）转成清晰的中文错误——与内核
 *  「扩展注册失败直接抛出，不吞异常」的约定一致 */
export async function connectStdio(spec: StdioServerSpec): Promise<McpConnection> {
  const transport = new StdioClientTransport({ command: spec.command, args: spec.args ?? [], cwd: spec.cwd });
  const client = new Client({ name: "miniharness", version: "0.7.0" });
  await client.connect(transport);

  const conn: McpConnection = {
    serverName: spec.serverName,
    client,
    async close() {
      await client.close();
      const idx = openConnections.indexOf(conn);
      if (idx !== -1) openConnections.splice(idx, 1);
    },
  };
  openConnections.push(conn);
  return conn;
}

/** main.ts 在 REPL 退出前调用一次：逐个关闭仍打开的 MCP 连接（结束对应子进程）。
 *  单个连接关闭出错只警告、不影响其余连接的清理——退出阶段不该因为一个连接卡住
 *  而让整个进程卡住退不出去 */
export async function closeAllMcpConnections(): Promise<void> {
  const conns = [...openConnections];
  for (const conn of conns) {
    try {
      await conn.close();
    } catch (err) {
      console.error(
        `[mcp] 关闭连接 "${conn.serverName}" 时出错（已忽略）：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
