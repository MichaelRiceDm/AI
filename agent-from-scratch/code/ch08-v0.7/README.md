# miniharness v0.7 —— MCP 与外部集成（第 08 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 08 章的完整可运行快照。
`kernel/` 四文件与 v0.6 **逐字节一致**，`extensions/file-tools/`、`extensions/memory/`、
`extensions/context/`、`extensions/permissions/`、`extensions/subagent/` 也**未改动一字**——
本章的新能力全部长在内核之外：新增 `extensions/mcp/`，让 miniharness 通过 **MCP（Model
Context Protocol）标准协议**真实连接一个外部工具服务器（MCP server），把它运行时才能
知道的工具集合**动态发现、动态注册**成 miniharness 自己的工具，模型可以像调用
`read_file`/`write_file` 一样调用它们——只不过这些工具背后不是本地手写的实现，而是一次
真实的跨进程 `tools/call` 请求。

**本章是全课程第一个、也是唯一计划内引入运行时依赖的章节**：见下方「为什么本章引入运行时
依赖」一节，这不是含糊带过的小事，而是一次需要在这里明说清楚的转折。

```
main.ts                    REPL 入口（本章改动：接入 mcp 扩展 + 退出前关闭 MCP 连接，banner 升 v0.7）
prompts.ts                 system prompt 结构化组装（与 v0.6 逐字节一致，未改动）
AGENT.md                   示例项目记忆（本章改动：零运行时依赖表述改为「唯一例外」说明）
untrusted-notes.txt        第 06 章教学素材（与 v0.6 一致，未改动）
mcp-sandbox/                本章新增：MCP filesystem server 唯一被授权访问的安全示例目录
└── notes.txt               示例文件，供 MCP 工具真实读取
kernel/                    极简内核（已冻结，四文件与 v0.6 逐字节一致）
├── llm.ts                 多模型适配层
├── tools.ts               工具注册表 + 三个内置基础工具
├── agent.ts                agent loop：五个扩展切点 + allowedTools 白名单
└── extensions.ts           扩展 API：register(api) → tools / hooks / commands（register 允许 async，
                             第 08 章第一次用到这一点——见下方说明）
extensions/
├── file-tools/            edit_file / write_file（与 v0.6 逐字节一致）
│   └── index.ts
├── memory/                项目记忆扩展（与 v0.6 逐字节一致）
│   └── index.ts
├── context/                上下文工程扩展（与 v0.6 逐字节一致）
│   ├── tokenizer.ts
│   ├── strategies.ts
│   └── index.ts
├── permissions/            权限与安全扩展（与 v0.6 逐字节一致，未改动）
│   ├── policy.ts
│   ├── confirm.ts
│   └── index.ts
├── subagent/               规划与 Subagent 扩展（与 v0.6 逐字节一致，未改动）
│   ├── todos.ts
│   ├── dispatch.ts
│   └── index.ts
└── mcp/                    MCP 与外部集成（本章新增）
    ├── client.ts            对官方 SDK Client 的生命周期封装：连接、登记、统一关闭
    └── index.ts              动态发现远程工具 → 改名注册为本地工具 → 转发调用；
                               before_tool/after_tool 打标签；/mcp 命令
```

## 运行步骤

前置要求：Node.js 20 或更高版本（Node 20+ 自带原生 `fetch`）。

```bash
# 1. 安装依赖（本章起 dependencies 不再是空对象，见下方说明）
npm install

# 2. 配置模型接入（二选一，见下节）

# 3. 启动
npm start
```

类型检查（不产出文件）：`npm run typecheck`

`npm install` 这一步会做两件与前几章不同的事：拉取运行时依赖
`@modelcontextprotocol/sdk`，以及把 `@modelcontextprotocol/server-filesystem`（本章用来
演示真实连接的 MCP server）装进 `devDependencies`。装好之后启动 `npm start` **不需要联网**
就能完成 MCP 连接——`main.ts` 用 `npx mcp-server-filesystem <目录>` 拉起这个 server，
`npx` 会优先使用本地 `node_modules` 里已经装好的版本，不会临时去 npm 源上现拉。

## 模型接入配置

通过 4 个环境变量选择模型，印证课程论点「Model 可替换，Harness 是重点」：

| 变量 | 说明 |
|---|---|
| `LLM_PROVIDER` | `anthropic` 或 `openai`（后者指一切 OpenAI 兼容端点） |
| `LLM_API_KEY` | 对应平台的 API Key |
| `LLM_BASE_URL` | 端点地址（Anthropic 默认官方地址；OpenAI 兼容端点通常必填） |
| `LLM_MODEL` | 模型名（Anthropic 默认 `claude-sonnet-5`；OpenAI 兼容端点必填） |

### 方式一：Anthropic 官方 API

bash / zsh：

```bash
export LLM_PROVIDER=anthropic
export LLM_API_KEY=sk-ant-xxxxxxxx
# 可选：export LLM_MODEL=claude-sonnet-5
npm start
```

PowerShell：

```powershell
$env:LLM_PROVIDER = "anthropic"
$env:LLM_API_KEY  = "sk-ant-xxxxxxxx"
npm start
```

### 方式二：OpenAI 兼容端点（DeepSeek / GLM / Qwen 等）

bash / zsh，以 DeepSeek 为例：

```bash
export LLM_PROVIDER=openai
export LLM_API_KEY=sk-xxxxxxxx
export LLM_BASE_URL=https://api.deepseek.com/v1
export LLM_MODEL=deepseek-chat
```

PowerShell，以智谱 GLM 为例：

```powershell
$env:LLM_PROVIDER = "openai"
$env:LLM_API_KEY  = "xxxxxxxx"
$env:LLM_BASE_URL = "https://open.bigmodel.cn/api/paas/v4"
$env:LLM_MODEL    = "glm-4-plus"
```

常用兼容端点速查（以各平台文档为准）：

| 平台 | `LLM_BASE_URL` | `LLM_MODEL` 示例 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-plus` |
| 阿里 Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |

未配置时运行 `npm start` 不会报堆栈错误，而是打印上述两种方式的完整配置引导后退出。

## 为什么本章引入运行时依赖

从第 01 章到第 07 章，`package.json` 的 `dependencies` 始终是空对象 `{}`——内核与全部
扩展手写、零第三方运行时包，是贯穿全课程的一条硬约束，也是「先理解协议、再谈框架」这个
教学理念的直接体现：LLM 请求怎么拼、工具调用怎么分发、权限怎么裁决，全部代码可读、可改。

**本章是这条约束下的第一个、也是唯一计划内的例外**：MCP 不是本课程发明的教学概念，而是
一个有官方规范、有真实生态（一堆现成的第三方 server：文件系统、数据库、浏览器、各种
SaaS……）的外部标准协议。它的协议细节——JSON-RPC 2.0 消息格式、stdio/HTTP 等多种
transport、初始化握手时的能力协商——都是**协议本身的复杂度**，不是本课程想教的东西；
手写一遍等于重新发明一个不兼容生态的轮子，学到的还是「miniharness 自己的方言」，而不是
「如何接入一个真实的外部标准」。这与前七章「手写是为了理解原理」的取舍方向正好相反：
这里手写反而会**妨碍**理解——用官方 `@modelcontextprotocol/sdk` 才能演示一次真实、
完整、协议正确的连接。

引入范围刻意收得很窄：只有 `extensions/mcp/client.ts` 一个文件 `import` 了这个包，
`kernel/` 四文件、其余五个扩展包一行代码都没有变化。这是「新能力只能从扩展长出来」这条
第 03 章立下的规矩在本章的又一次兑现——运行时依赖是个例外，但「内核不为任何新能力开洞」
不是例外。

## MCP server 的运行前置要求

本章连接的是官方参考实现 **`@modelcontextprotocol/server-filesystem`**：一个只做文件
系统读写的 MCP server，无需注册任何账号、无需任何 API key，符合「示例代码不该给学员
增加额外的接入门槛」这条原则。它以 `devDependencies` 的形式装进本快照——注意这个包
**不是运行时依赖**：`extensions/mcp/` 里没有任何一行代码 `import` 它，我们只是把它当作
一个外部命令（`npx mcp-server-filesystem <目录>`）拉起成子进程，这与 `run_command`
工具执行任意 shell 命令是同一层次的关系（调用外部程序，而非在自己的模块图里引入它的
代码）。放进 `devDependencies` 是为了让 `npm install` 一次性把它装好，`npm start` 时
`npx` 能立刻在本地找到它，不必现场联网、也不必看运气等一次不确定的下载。

`main.ts` 把它限定在项目内的 `mcp-sandbox/` 目录（用绝对路径传给子进程，不依赖
「一定是从项目根目录启动」这个假设）——这是「安全的示例目录」的字面意思：MCP server
读写不到这个目录之外的任何文件，包括本项目自己的源码。想验证这一点，`/mcp` 命令能看到
实际启动它用的完整命令行，也可以自己调用 `mcp__filesystem__list_allowed_directories`
工具直接问它自己被授权访问哪里。

## 标准协议接入：tools/list + tools/call 动态注册

前七章的每一个工具——`read_file`、`write_file`、`write_todos`……——都是**手写注册**的：
工具名、`description`、参数 schema 在源码里写死，编译期就完全确定。本章的 MCP 工具走的
是完全不同的路径：

```ts
const { tools } = await conn.client.listTools();     // 运行时才知道有哪些工具
for (const t of tools) {
  const localName = localToolName(spec.name, t.name); // 改名避免撞车（见下）
  api.registerTool({ name: localName, description: ..., input_schema: t.inputSchema }, run);
}
```

`kernel/extensions.ts` 的 `Extension.register` 从设计之初就允许返回 `Promise`——那句
注释写着「第 08 章 MCP 要先连上服务器才知道有哪些工具可注册」，本章正是兑现这个伏笔：
`mcp` 扩展的 `register(api)` 是 `async` 函数，先 `await connectStdio(...)` 建立连接、
`await client.listTools()` 拿到清单，再逐个调用 `api.registerTool`——这几行代码本身没有
任何新奇之处，新奇的是「注册时机」：不是模块加载时就确定好的静态列表，而是一次真实
握手之后才知道的动态结果。

**命名冲突是真实踩到的坑，不是假想出来的教学场景**：filesystem server 暴露的
`read_file`/`write_file`/`edit_file` 与 miniharness 已有的同名工具（内核的 `read_file`，
`file-tools` 的 `write_file`/`edit_file`）**直接撞车**——`kernel/tools.ts` 的
`registerTool` 对重名工具直接抛错（「不允许重名」），本章开发过程中第一次跑通整条链路时
就是被这个错误挡住的。解法是本地改名：把远程工具名前缀成
`mcp__<serverName>__<remoteToolName>`（与 Claude Code 接入 MCP 工具时使用的命名约定
一致），模型看到 `mcp__filesystem__read_file` 也能顺带读出「这是通过 MCP 连的
filesystem server 提供的能力，不是本地内置工具」这层信息。调用侧的转发同样朴素：

```ts
const result = await entry.conn.client.callTool({ name: entry.remoteName, arguments: input });
```

这一行就是「转发成真实 `tools/call` 请求」的全部实现——序列化、发送、等待响应、
反序列化，SDK 已经封装好了，`extensions/mcp/` 不重新发明协议，只做「登记、转发、
清理」这三件本课程关心的事。

## 自定义 hooks：给 MCP 调用打标签

内核冻结时定下的五个 hook 切点已经够用，本章不新增、也不需要新增切点，只是给
`before_tool`/`after_tool` 添了一种新用法：**区分「这次调用是本地工具还是 MCP 远程
工具」**。`before_tool` 打印一行转发提示，`after_tool` 累计一份「本地 N 次 / MCP 远程
M 次」的会话统计，`/mcp` 命令随时能看到：

```ts
api.registerHook("before_tool", (call) => {
  const entry = registry.get(call.name);
  if (entry) console.log(`  ⇄ [MCP] 转发调用：${call.name} → ${entry.remoteName}`);
});
api.registerHook("after_tool", (call) => {
  if (registry.has(call.name)) stats.mcpCalls += 1; else stats.localCalls += 1;
});
```

两个钩子都**只观察、不裁决**——不返回值，永远放行，真正的允许/拒绝完全交给 ch06
`permissions` 扩展已经注册在同一切点上的钩子。`main.ts` 里 `permissions` 排在 `mcp`
前面加载，`before_tool` 的钩子数组按注册顺序依次执行（见 `kernel/extensions.ts` 的
`runBeforeTool`）：permissions 的钩子先跑，真正决定「allow / deny / 要不要问人」；
mcp 的钩子后跑，只在允许通过之后的观察阶段贴一个标签。这正是 hook 机制「多个扩展各自
独立地观察/干预同一个切点，互不覆盖」的设计初衷——不需要为了这一个教学场景去改内核，
也不需要两个扩展互相知道对方的存在。

## 与 ch06 permissions 的真实交互

`extensions/permissions/policy.ts` 本章**没有改动一个字符**，它的规则表自然也不认识
`mcp__filesystem__read_text_file`、`mcp__filesystem__write_file` 这些新工具名——这与
ch07 的 `write_todos`/`dispatch_subagent` 撞上同一条兜底规则是同一个故事：规则表按
工具名精确匹配，`evaluatePolicy` 找不到任何一条命中的规则时，默认转人工确认。下方
「完整运行记录」里能看到，**MCP 来源的每一次调用**——不管是只读的 `list_directory`
还是会真实写盘的 `write_file`——第一次都会弹出确认提示。这不是本章刻意加的特殊处理，
是权限层按既有设计对「不认识的新工具」一视同仁：本章判断不需要、也不应该为 MCP 工具
设计特别的免检通道——毕竟一个新接入的外部 server 到底会不会做危险操作，Harness 一开始
完全不知道，「先问一下」正是稳妥的默认姿态，跟本地新工具没有区别对待的道理。

## 完整运行记录（真实运行记录）

下面这段完整节选自本章开发过程中的一次真实运行（DeepSeek 兼容端点，`deepseek-chat`），
覆盖「启动时真实连接 MCP server → 动态发现并注册 14 个远程工具 → 模型调用 MCP 工具读取
沙箱目录 → 触发 permissions 确认 → 模型用 MCP 工具真实写入一个新文件 → `/mcp` 查看
会话统计」这一次完整链路。为便于阅读，终端原有的 ANSI 颜色码已去掉；本机 npm 环境自身
打印的配置警告（与 miniharness 无关）已略去。

启动阶段——真实连接、真实发现、真实动态注册：

```text
Secure MCP Filesystem Server running on stdio
Client does not support MCP Roots, using allowed directories set from server args: [
  '<你的项目目录>\\agent-from-scratch\\code\\ch08-v0.7\\mcp-sandbox'
]
  ⇄ 已连接 MCP server "filesystem"，发现并动态注册 14 个工具（前缀 mcp__filesystem__）
miniharness v0.7 —— MCP 与外部集成（模型：openai / deepseek-chat）
已加载扩展：file-tools、memory、context、permissions、subagent、mcp。输入你的问题，/help 查看工具与命令，/todos 查看待办列表，/permissions 查看权限规则，/mcp 查看已连接的 MCP server，exit / quit 退出。
```

`/help` 摘录（21 个工具中，本地 7 个与 v0.6 完全一致，新增的 14 个全部来自这次动态发现，
下面只截取其中几条，完整列表见你自己运行的输出）：

```text
  mcp__filesystem__read_file —— [MCP · filesystem] Read the complete contents of a file as text. DEPRECATED: Use read_text_file instead.
  mcp__filesystem__read_text_file —— [MCP · filesystem] Read the complete contents of a file from the file system as text...
  mcp__filesystem__write_file —— [MCP · filesystem] Create a new file or completely overwrite an existing file with new content...
  mcp__filesystem__list_directory —— [MCP · filesystem] Get a detailed listing of all files and directories in a specified path...
  mcp__filesystem__list_allowed_directories —— [MCP · filesystem] Returns the list of directories that this server is allowed to access...
```

对话部分：

```text
你 > 请使用 MCP 提供的工具（工具名以 mcp__filesystem__ 开头）完成两件事：先列出 mcp-sandbox 目录下的文件，再读取 notes.txt 的完整内容；然后用一句话总结这个目录的用途。
  ✦ 已加载项目记忆 AGENT.md（492 字符），/memory 可查看
  ⚙ mcp__filesystem__list_directory {"path":"mcp-sandbox"}
  ⚠ 需要确认：mcp__filesystem__list_directory {"path":"mcp-sandbox"}
    原因：工具 "mcp__filesystem__list_directory" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__list_directory → list_directory
  ⚙ mcp__filesystem__read_text_file {"path":"mcp-sandbox/notes.txt"}
  ⚠ 需要确认：mcp__filesystem__read_text_file {"path":"mcp-sandbox/notes.txt"}
    原因：工具 "mcp__filesystem__read_text_file" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__read_text_file → read_text_file
  ⧉ prompt cache 命中 3968/4254 input token（约 93%），这部分按打折价计费
  ⚙ mcp__filesystem__list_allowed_directories {}
  ⚠ 需要确认：mcp__filesystem__list_allowed_directories {}
    原因：工具 "mcp__filesystem__list_allowed_directories" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__list_allowed_directories → list_allowed_directories
  ⚙ list_files {"path":"."}
  ⧉ prompt cache 命中 4224/4634 input token（约 91%），这部分按打折价计费
  ⚙ mcp__filesystem__list_directory {"path":"."}
  ⚠ 需要确认：mcp__filesystem__list_directory {"path":"."}
    原因：工具 "mcp__filesystem__list_directory" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__list_directory → list_directory
  ⚙ mcp__filesystem__read_text_file {"path":"notes.txt"}
  ⚠ 需要确认：mcp__filesystem__read_text_file {"path":"notes.txt"}
    原因：工具 "mcp__filesystem__read_text_file" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__read_text_file → read_text_file
  ⧉ prompt cache 命中 4736/4878 input token（约 97%），这部分按打折价计费

**结论：** `mcp-sandbox` 是 miniharness 第 08 章用于演示 MCP（Model Context Protocol）文件系统工具的**安全沙箱目录**。

MCP 的 filesystem server 被限制只能访问这个目录，其中的 `notes.txt` 明确说明了这一点——它是一个受控的隔离测试环境，模型通过 MCP 工具只能读写该目录下的文件，不会触及项目其他文件或系统路径，从而安全地演示 MCP 协议的文件操作能力。

你 > 很好。现在请用 mcp__filesystem__write_file 在 mcp-sandbox 目录下创建一个名为 ch08-mcp-demo.txt 的文件，内容是你从 notes.txt 里读到的那句话小结，再用一句话确认写入成功。
  ⧉ prompt cache 命中 4864/5043 input token（约 96%），这部分按打折价计费
  ⚙ mcp__filesystem__write_file {"path":"ch08-mcp-demo.txt","content":"mcp-sandbox 是 miniharness 第 08 章用于演示 MCP 文件系统工具的安全沙箱目录，MCP filesystem server 被限制只能访问这个目录，不会触及项目其他文件或系统路径。"}
  ⚠ 需要确认：mcp__filesystem__write_file {"path":"ch08-mcp-demo.txt","content":"mcp-sandbox 是 miniharness 第 08 章用于演示 MCP 文件系统工具的安全沙箱目录，MCP filesystem server 被限制只能访问这个目录，不会触及项目其他文件或系统路径。"}
    原因：工具 "mcp__filesystem__write_file" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ⇄ [MCP] 转发调用：mcp__filesystem__write_file → write_file
  ⧉ prompt cache 命中 5120/5186 input token（约 99%），这部分按打折价计费

结论：文件已成功写入。`mcp-sandbox/ch08-mcp-demo.txt` 已创建，内容为 `notes.txt` 那句话的小结（沙箱隔离的 MCP 演示目录）。

你 > /mcp

已连接的 MCP server：
- filesystem：已注册 14 个工具（npx mcp-server-filesystem <你的项目目录>\agent-from-scratch\code\ch08-v0.7\mcp-sandbox）

本会话工具调用统计：MCP 远程 6 次、本地 1 次

你 > exit
```

这次运行额外验证了：`mcp-sandbox/ch08-mcp-demo.txt` 真的出现在了磁盘上，内容与模型
在 `notes.txt` 里实际读到的信息吻合——不是模型编造的文本，而是真的走完了「连接 MCP
server → 发现工具 → 模型决定调用 → 人工确认 → 转发成真实 `tools/call` → 落盘」这条
完整链路。这份演示文件本身不随快照分发（`mcp-sandbox/` 只保留 `notes.txt`），运行本
演示会在你自己的目录下重新生成它，这与 ch07 的 `ch07-subagent-summary.txt` 是同一种
约定。进程退出（`exit`）后没有残留任何子进程——`main.ts` 在 REPL 循环结束后调用了
`closeAllMcpConnections()`，`filesystem` server 对应的子进程被正常关闭。

## 常见坑

### 1. MCP 工具第一次调用为什么总要确认

见上文「与 ch06 permissions 的真实交互」——`policy.ts` 的规则表按工具名精确匹配，
不认识任何 `mcp__` 前缀的新工具名，命中的是「不认识的工具，默认转人工确认」这条兜底
规则。这不是 bug，也不是本章专门为 MCP 加的限制，是权限层对所有陌生工具一视同仁的
结果。

### 2. 自动化脚本喂输入时，既要应付「你 > 」也要应付「是否允许？」

延续 ch06/ch07 已经记录的坑：本章一次真实的用户提问可能同时触发好几次
`before_tool`/确认（本章的真实记录里，第一轮提问就连续触发了 5 次确认），确认次数
和触发时机取决于模型当次的调用节奏。真人在终端上敲键盘不会有这个问题；写自动化脚本
驱动时，稳妥的做法仍然是监听子进程 stdout，识别到「是否允许？(y/N) > 」就回一次
`y`、识别到「你 > 」提示符重新出现再发下一条真实指令，而不是猜测确认会出现几次、
提前拼好一整串 `"y\ny\n..."` 冲进去。

### 3. Windows 下 `npx` 拉起子进程为什么没有卡住

`@modelcontextprotocol/sdk` 的 `StdioClientTransport` 底层用的是 `cross-spawn`
（而不是 Node 内置 `child_process.spawn` 的默认行为）——`cross-spawn` 专门处理了
Windows 上 `.cmd`/`.ps1` 脚本（`npx` 本身就是这样一个脚本）在 `shell: false` 模式下
的正确解析，本章在 Windows 环境下开发验证时没有额外做任何平台判断，这是 SDK 自己的
工作，值得知道但不需要我们操心。

### 4. 进程被强制杀死（而非正常 `exit`）时，MCP 子进程需要手动清理

`closeAllMcpConnections()` 挂在 REPL 循环正常结束之后——如果你用 `Ctrl+C` 强制终止
`npm start` 本身（而不是在提示符下输入 `exit`），Node 进程会被直接杀掉，没有机会走到
这行清理代码，`mcp-server-filesystem` 子进程可能变成孤儿进程残留在后台（多数系统里
父进程终止后子进程会随之终止，但不同操作系统/终端的信号传递行为不完全一致，不能
100%保证）。这与 v0.6 及更早章节的行为并无本质区别（`Ctrl+C` 本来就是不走清理路径的
强制退出），只是本章第一次有一个真实子进程需要惦记这件事——发现终端里有游离的
`node`/`mcp-server-filesystem` 进程时，手动结束它即可。

## 安全提示

MCP filesystem server 被限定只能访问 `mcp-sandbox/` 这一个目录，这是本章刻意选择的
安全默认值，但道理和 ch07 的「子 Agent 默认只读」一样：**范围收紧是配置出来的，不是
protocol 自带的保证**。如果你把 `main.ts` 里传给它的目录换成更大范围的路径（比如整个
用户主目录），它就能读写你换过去的那个范围内的一切文件——这与 `file-tools` 扩展直接
操作真实磁盘是同一层次的风险，请只把它指向你信任、且有版本管理（如 git）可回滚的目录。
另外别忘了：无论 MCP server 自身的权限范围多大，调用仍然要过 ch06 permissions 的
`before_tool` 这一关，该确认的还是会确认——「协议层的沙箱」和「Harness 层的权限确认」
是两道独立的防线，缺一不可。

## 预期 API 费用

一次典型的 MCP 编排（如上方真实记录）会触发主 Agent 2~3 轮模型调用，每轮请求都携带
对话历史，合计消耗几千到一万多 token（上面这次真实运行合计约 2.4 万 input token、
命中 prompt cache 的部分按打折价计费）。量级参考：用 `claude-sonnet-5`（$3/百万输入
token、$15/百万输出 token）单次这样的编排约 0.01~0.03 美元；用 DeepSeek 等低价模型
约为其十分之一到几十分之一（视缓存命中情况）。MCP 连接本身不产生任何 API 费用——
它只是本地进程间通信，真正花钱的始终是发给 LLM 的请求。学习本章把玩半小时，花费通常
在几元人民币以内。
