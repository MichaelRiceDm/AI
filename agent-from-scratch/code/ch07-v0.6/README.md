# miniharness v0.6 —— 规划与 Subagent（第 07 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 07 章的完整可运行快照。
`kernel/` 四文件与 v0.5 **逐字节一致**，`extensions/file-tools/`、`extensions/memory/`、
`extensions/context/`、`extensions/permissions/` 也**未改动一字**——本章的新能力全部长在内核
之外：新增 `extensions/subagent/`，做两件事：给模型一个 `write_todos` 工具，把复杂任务的
拆解过程变成一份看得见的待办清单；给模型一个 `dispatch_subagent` 工具，可以派生一个能力
可收窄（典型场景：只读）的子 Agent 去独立完成一件子任务，只把它的最终结论带回来。
`main.ts` 只做了「接进这个扩展」的接线（外加一处不得不做的小调整：provider 要提前创建，
因为 subagent 扩展需要用它来派生子 Agent）。零运行时依赖不变。

```
main.ts                    REPL 入口（本章改动：provider 提前创建 + 接入 subagent 扩展，banner 升 v0.6）
prompts.ts                 system prompt 结构化组装（与 v0.5 逐字节一致，未改动）
AGENT.md                   示例项目记忆（与 v0.5 内容一致，仅版本号引用同步为 v0.6）
untrusted-notes.txt        第 06 章教学素材（与 v0.5 一致，未改动）
kernel/                    极简内核（已冻结，四文件与 v0.5 逐字节一致）
├── llm.ts                 多模型适配层
├── tools.ts               工具注册表 + 三个内置基础工具
├── agent.ts                agent loop：五个扩展切点 + allowedTools 白名单（本章第一次真正传值使用）
└── extensions.ts          扩展 API：register(api) → tools / hooks / commands
extensions/
├── file-tools/            edit_file / write_file（与 v0.5 逐字节一致）
│   └── index.ts
├── memory/                项目记忆扩展（与 v0.5 逐字节一致）
│   └── index.ts
├── context/                上下文工程扩展（与 v0.5 逐字节一致）
│   ├── tokenizer.ts
│   ├── strategies.ts
│   └── index.ts
├── permissions/            权限与安全扩展（与 v0.5 逐字节一致，未改动）
│   ├── policy.ts
│   ├── confirm.ts
│   └── index.ts
└── subagent/               规划与 Subagent 扩展（本章新增）
    ├── todos.ts             待办列表状态：TodoItem/TodoStatus 类型 + setTodos/getTodos/formatTodos
    ├── dispatch.ts           子 Agent 的构造与运行：dispatchSubagent()，只读默认集 + 禁止列表
    └── index.ts              注册 write_todos / dispatch_subagent 两个工具 + /todos 命令
```

## 运行步骤

前置要求：Node.js 20 或更高版本（Node 20+ 自带原生 `fetch`）。

```bash
# 1. 安装开发依赖（只有 typescript / tsx / @types/node，运行时零依赖）
npm install

# 2. 配置模型接入（二选一，见下节）

# 3. 启动
npm start
```

类型检查（不产出文件）：`npm run typecheck`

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
npm start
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

## 规划与 Subagent：两件事

前几章的 Agent 拿到一个复杂任务后是「边想边做」：模型自己在脑子里规划步骤，用户看不见
计划、模型自己也容易在多轮工具调用之后忘了还有哪些事没做。本章 `extensions/subagent/`
解决的正是这个问题，分两件相关但独立的事。

### 1. `write_todos`：把任务拆解显式化（`todos.ts`）

一个工具，一份状态：模型每次调用 `write_todos` 都要提交**完整**的待办列表（不是「新增
一条」「改一条状态」这类增量 patch），Harness 原样存起来、原样打印。这是 Claude Code
的 TodoWrite 工具同款设计：

```ts
export type TodoStatus = "pending" | "in_progress" | "completed";
export interface TodoItem { content: string; status: TodoStatus }
```

为什么是「整体替换」而不是「创建一条 / 标记完成一条」这类更细粒度的 API？因为模型自己
在推理过程中本来就要维护「当前清单是什么样」这份状态（它在对话历史里能看到自己上一次
提交的清单和其结果），Harness 没必要再实现一套「按 id 定位、增量修改」的逻辑——接住
最新一份完整状态、存起来、打印出来，就是这个工具全部的职责。没有 `id` 字段也是因为整体
替换让 id 变得没有必要：数组顺序本身就是这次提交的顺序。

`/todos` 命令随时可以查看当前清单，与 `context`/`memory`/`permissions` 几个扩展的
`/context`/`memory`/`permissions` 命令同一设计取舍：状态是模块级闭包变量，一个进程
服务一个 REPL 会话足够用（也因此待办列表**不会跨进程持久化**——重启程序清单清零，
见下方「常见坑」）。

### 2. `dispatch_subagent`：派生一个能力可收窄的子 Agent（`dispatch.ts`）

这是 `kernel/agent.ts` 构造器第三个参数 `allowedTools?: string[]` 第一次被真正传值
使用——该参数从第 03 章内核冻结起就已经预留，注释写着「为第 07 章‘只读子 Agent’预留」，
本章兑现这个伏笔。

`dispatch_subagent` 做的事情，字面意义上就是 `new` 一个 `Agent` 实例：

```ts
const subagent = new Agent(options.provider, options.system, filtered);
return subagent.run(task);
```

- **task**（必传）：交给子 Agent 的完整任务描述，会成为子 Agent 那次会话里唯一的一条
  用户输入；
- **allowed_tools**（可选）：子 Agent 能看到、能调用的工具名单。不传时默认给
  `["read_file", "list_files"]`——本章主打的教学场景是「调查/summarize 一个目录、
  读一堆文件后给出摘要」这类子任务，只看、不动手；子任务如果确实需要写文件或执行命令，
  调用方需要显式传入更大的工具名单。

**上下文隔离的真相很朴素**：子 Agent 的 `messages` 数组是它自己 `new` 出来的、全新的
私有状态，跟主 Agent 的 `messages` 完全是两个对象，没有任何共享或拷贝。子 Agent 内部
产生的每一轮工具调用、每一次模型往返，都只活在它自己的 `messages` 里；`dispatchSubagent`
函数跑完之后这个实例就没人再引用了。主 Agent 从始至终只看到 `dispatch_subagent` **这一次**
工具调用的最终 `tool_result`——中间过程消失得干干净净。下方「完整编排演示」会具体指出
终端上哪些行属于子 Agent、它们为什么不会占用主 Agent 之后每一轮都要携带的上下文。

**但「隔离」不是绝对的**：子 Agent 和主 Agent 用的是 `kernel/extensions.ts` 里**同一份**
全局钩子注册表与工具注册表——D20 定稿已经明确「子 Agent 仍与父共享全局注册表，明确不做
per-agent 注册表」。这意味着子 Agent 调用工具时，一样会触发 permissions 扩展的
`before_tool` 裁决、一样会触发 memory 扩展的 `session_start`（会重新读一遍 `AGENT.md`，
终端上会看到「已加载项目记忆」再打印一次）、一样会经过 context 扩展的 token 估算与压缩
判断——这些扩展的内部状态是模块级闭包变量，子 Agent 和主 Agent 共用同一份，不做隔离。
全课程只有「对话历史」这一样东西是真正按 Agent 实例隔离的，本章如实交代这一点，好过
假装子 Agent 是一个完全独立的沙箱。

**两条硬性排除**（`dispatch.ts` 的 `FORBIDDEN_FOR_SUBAGENT`）：无论调用方怎么传
`allowed_tools`，子 Agent 都拿不到：

- `dispatch_subagent` 本身——杜绝子 Agent 再派生子子 Agent（本章明确不做的复杂度）；
- `write_todos`——待办列表是主 Agent 的规划工具，子任务的产出应该是一段文字结论，
  不应该反过来改主 Agent 的计划表。

### 与 ch06 permissions 的真实交互（值得留意）

`extensions/permissions/policy.ts` 本章**没有改动一个字符**，而它的默认规则表也确实
不认识 `write_todos` / `dispatch_subagent` 这两个新工具名。按 `evaluatePolicy` 的兜底
逻辑——「规则没覆盖到的工具，默认转人工确认」——这两个工具的**每一次调用**都会弹出
确认提示，即使 `write_todos` 本身完全不碰磁盘、没有任何真实风险。这不是 bug，是
ch06「不认识的东西，宁可问一下」这条设计取舍的自然延伸；本章按硬性规则不修改
`policy.ts`，选择保留这个真实但略显啰嗦的交互，而不是悄悄改动一个被声明为「不变」的
文件。真要打磨体验，在真实项目里应该给 `defaultPolicy` 补一条
`{ verdict: "allow", tools: ["write_todos"], reason: "..." }`——这行改动留给你做练习。

## 扩展机制速览

一个扩展就是「一个名字 + 一个 `register` 函数」，加载时内核把 `ExtensionAPI` 递给它：

```ts
import type { Extension } from "../../kernel/extensions.js";

const myExtension: Extension = {
  name: "my-extension",
  register(api) {
    api.registerTool(def, run);              // 给模型一个新工具
    api.registerHook("before_tool", fn);     // 在 agent loop 的固定切点观察或干预
    api.registerCommand("mycmd", fn, "说明"); // 给用户一个新的 /mycmd 命令
  },
};
export default myExtension;
```

本章的 `subagent` 扩展只用了 `registerTool` 与 `registerCommand` 两个注册口，**没有
注册任何 hook**——这是内核冻结后第一个不碰 hook 切点的扩展（ch04/ch05/ch06 都靠 hook
拿到能力）。五个 hook 切点仍然是全部切点，内核冻结后不会再多：

| 切点 | 时机 | 能做什么 | 哪章用它 |
|---|---|---|---|
| `session_start` | Agent 首次运行前（一次） | 向 system prompt 追加内容 | ch04 memory；ch06 permissions（提示注入防护提醒） |
| `before_request` | 每次请求模型前 | 改写 / 压缩对话历史 | ch05 context |
| `after_response` | 每次模型响应后 | 观测响应（只读） | ch05 context（观测 usage） |
| `before_tool` | 每次工具执行前 | 拦截调用 / 改写入参 | ch06 permissions |
| `after_tool` | 每次工具执行后 | 观测执行结果（只读） | ch09 trace |

REPL 里以 `/` 开头的输入走命令表（本地处理，不经过模型、不产生 API 费用），内置 `/help`
可随时查看当前已注册的全部工具与命令，本章新增 `/todos`。

## 完整编排演示（真实运行记录）

下面这段完整节选自本章开发过程中的一次真实运行（DeepSeek 兼容端点，`deepseek-chat`），
覆盖「主 Agent 拆 todo → 分派只读子 Agent 做调查类子任务 → 汇总子 Agent 结果 → 继续
完成剩余 todo」这一次完整编排。为便于阅读，终端原有的 ANSI 颜色码已去掉，超长的
`write_file` 内容按终端本身的截断规则（工具调用打印超过 120 字符自动截断）原样保留。

```text
miniharness v0.6 —— 规划与 Subagent（模型：openai / deepseek-chat）
已加载扩展：file-tools、memory、context、permissions、subagent。输入你的问题，/help 查看工具与命令，/todos 查看待办列表，/permissions 查看权限规则，exit / quit 退出。

你 > 我要完成一个多步骤任务，请先调用 write_todos 把它拆解成两项待办：1) 派生一个只读子 Agent 去调查 extensions/subagent/ 目录下每个文件的职责；2) 根据子 Agent 的结论，用 write_file 在当前目录创建 ch07-subagent-summary.txt 写入摘要。拆完清单后不要立即执行，先停下来等我确认。
  ✦ 已加载项目记忆 AGENT.md（396 字符），/memory 可查看
  ⧉ prompt cache 命中 1664/1876 input token（约 89%），这部分按打折价计费
  ⚙ write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"pending"},{"content":"根据子 Agent 结...
  ⚠ 需要确认：write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"pending"},{"content":"根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要","status":"pending"}]}
    原因：工具 "write_todos" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ☰ 待办列表已更新（共 2 项）
  ⧉ prompt cache 命中 1792/2037 input token（约 88%），这部分按打折价计费

清单已就绪，目前两项均为 待执行 状态。请确认是否开始执行第 1 项——派生子 Agent 去调查 `extensions/subagent/` 目录？

你 > /todos

1. [ ] 派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责
2. [ ] 根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要

进度：0/2 已完成

你 > 很好，现在执行第 1 步：请调用 dispatch_subagent（不要传 allowed_tools，使用默认只读集）去调查 extensions/subagent/ 目录，任务描述里明确要求子 Agent 只能用 read_file / list_files，不能自己修改任何文件。拿到子 Agent 的结论后，调用 write_todos 把第 1 项标记为 completed、第 2 项标记为 in_progress。
  ⧉ prompt cache 命中 2048/2175 input token（约 94%），这部分按打折价计费
  ⚙ dispatch_subagent {"task":"调查 extensions/subagent/ 目录下每个文件的职责。请先用 list_files 列出该目录下所有文件，然后逐个 read_file 读取它们...
  ⚠ 需要确认：dispatch_subagent {"task":"调查 extensions/subagent/ 目录下每个文件的职责。请先用 list_files 列出该目录下所有文件，然后逐个 read_file 读取它们的内容，最后给出每个文件职责的摘要说明。注意：你只能用 read_file 和 list_files 两个工具，不能修改任何文件。"}
    原因：工具 "dispatch_subagent" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y

  ▶ 派生子 Agent 执行子任务：调查 extensions/subagent/ 目录下每个文件的职责。请先用 list_files 列出该目录下所有文件，然后逐个 read_file 读取它们...
  ✦ 已加载项目记忆 AGENT.md（396 字符），/memory 可查看
  ⚙ list_files {"path":"extensions/subagent"}
  ⧉ prompt cache 命中 896/993 input token（约 90%），这部分按打折价计费
  ⚙ read_file {"path":"extensions/subagent/index.ts"}
  ⚙ read_file {"path":"extensions/subagent/dispatch.ts"}
  ⚙ read_file {"path":"extensions/subagent/todos.ts"}
  ⧉ prompt cache 命中 1024/4661 input token（约 22%），这部分按打折价计费
  ◀ 子 Agent 已完成（其对话历史与中间工具调用不会进入主 Agent 上下文）
  ⧉ prompt cache 命中 2176/2840 input token（约 77%），这部分按打折价计费
  ⚙ write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"completed"},{"content":"根据子 Agent 结...
  ⚠ 需要确认：write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"completed"},{"content":"根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要","status":"in_progress"}]}
    原因：工具 "write_todos" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ☰ 待办列表已更新（共 2 项）
  ⧉ prompt cache 命中 3072/3142 input token（约 98%），这部分按打折价计费

第 1 步已完成。现在等待你确认后执行第 2 步——用子 Agent 的结论创建 `ch07-subagent-summary.txt`。是否继续？

你 > /todos

1. [x] 派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责
2. [~] 根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要

进度：1/2 已完成

你 > 现在执行第 2 步：根据刚才子 Agent 给出的调查结论，调用 write_file 在当前目录创建 ch07-subagent-summary.txt，写入这份摘要内容；写完后调用 write_todos 把第 2 项也标记为 completed，并给我一句话总结。
  ⧉ prompt cache 命中 3072/3245 input token（约 95%），这部分按打折价计费
  ⚙ write_file {"path":"ch07-subagent-summary.txt","content":"extensions/subagent/ 目录文件职责摘要\n========================================\n...
  ⚠ 需要确认：write_file {"path":"ch07-subagent-summary.txt","content":"extensions/subagent/ 目录文件职责摘要\n========================================\n\n该目录是 miniharness 的「子 Agent 扩展」模块，包含 3 个文件：\n\n1. index.ts — 扩展入口与工具注册\n   定义并注册 write_todos（待办列表管理）、dispatch_subagent（派生子 Agent）\n   两个工具，以及 /todos 控制台命令 ...(下略，完整内容见运行后生成的 ch07-subagent-summary.txt)..."}
    原因：会改动本机文件或执行命令，需人工确认
    是否允许？(y/N) > y
  ⧉ prompt cache 命中 3200/3639 input token（约 88%），这部分按打折价计费
  ⚙ write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"completed"},{"content":"根据子 Agent 结...
  ⚠ 需要确认：write_todos {"todos":[{"content":"派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责","status":"completed"},{"content":"根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要","status":"completed"}]}
    原因：工具 "write_todos" 不在已知规则内，默认转人工确认
    是否允许？(y/N) > y
  ☰ 待办列表已更新（共 2 项）
  ⧉ prompt cache 命中 3712/3802 input token（约 98%），这部分按打折价计费

一句话总结：已派生子 Agent 调查 extensions/subagent/ 下 3 个文件（index.ts、dispatch.ts、todos.ts）的职责，并将摘要写入 ch07-subagent-summary.txt，两项待办全部完成 ✅

你 > /todos

1. [x] 派生只读子 Agent 调查 extensions/subagent/ 目录下每个文件的职责
2. [x] 根据子 Agent 结论，创建 ch07-subagent-summary.txt 写入摘要

进度：2/2 已完成

你 > exit
```

**怎么从这段记录里读出「上下文隔离」**：注意「已加载项目记忆 AGENT.md」这一行出现了
**两次**——第一次是主 Agent 首次提问时触发的 `session_start`；第二次夹在
`▶ 派生子 Agent 执行子任务` 和 `◀ 子 Agent 已完成` 之间，是子 Agent 这个全新
`Agent` 实例自己的 `session_start`，与主 Agent 完全独立触发。`▶`/`◀` 之间的
`list_files` 与三次 `read_file` 都是子 Agent 自己的工具调用，只发生在它自己的
`messages` 数组里；子 Agent 跑完后，主 Agent 通过 `dispatch_subagent` 这一次工具
调用拿到的，只是它的最终结论文本（被写进后续 `write_todos` 调用与最终摘要里的那份
「index.ts / dispatch.ts / todos.ts 各自职责」的内容）——子 Agent 内部具体读了哪些
文件、读了几遍、中间想了什么，都没有进入主 Agent 之后每一轮都要携带的对话历史。

（本次运行还额外验证了：`write_file` 真的把子 Agent 的调查结论写进了磁盘上的
`ch07-subagent-summary.txt`，内容与子 Agent 实际读到的三个文件逐一吻合，说明这不是
模型编造的摘要，而是真的经过了「读源码 → 总结 → 落盘」的完整链路。这份演示文件本身
不随快照分发，运行本演示会在你自己的目录下重新生成它。）

## 常见坑

### 1. `write_todos` / `dispatch_subagent` 为什么每次都要人工确认

见上文「与 ch06 permissions 的真实交互」——这两个新工具没有被 `policy.ts` 的规则表
覆盖到，命中的是「不认识的工具，默认转人工确认」这条兜底规则。第一次遇到时容易以为
是 bug，其实是权限层按设计在保守行事。

### 2. 待办列表不会跨进程持久化

`todos.ts` 的状态是模块级闭包变量，活在当前 Node 进程的内存里。退出 `npm start` 再
重新启动，`/todos` 会显示「当前待办列表为空」——这与 `context`/`permissions` 扩展的
会话统计、`memory` 扩展的注入内容是同一种限制（进程重启 = 状态清零），不是本章特有
的缺陷，只是待办清单这种「看得见的计划」更容易让人误以为它应该被记住。真要跨会话
保留计划，需要落盘（比如写进一个 `TODOS.json`），这是留给你的练习方向之一。

### 3. 自动化脚本喂多行输入时，确认提示的应答顺序不能靠猜

延续 ch06 已经记录的坑：同一个 `readline.Interface` 上连续多个 `question()` 调用，
会按「谁先问、谁先拿下一行输入」的顺序消费管道喂入的多行文本，而不是按你脑子里设想的
「这一行是回答哪个提示」来配对。本章每一次 `write_todos` / `dispatch_subagent` /
`write_file` 都可能触发一次确认，而具体触发几次、在哪一轮触发，取决于模型当次的
调用节奏——不是固定次数。真人在终端上敲键盘时看得见提示、逐条应答，不会有这个问题；
但如果要写自动化脚本去驱动它（比如 ch09 的 evals harness），不能简单地把一串
`"y\ny\ny\n"` 一次性管道喂进去赌顺序对得上，稳妥的做法是像本章开发时验证真实运行
那样：监听子进程 stdout，检测到确认提示的文本再回应 `y`，检测到主循环提示符
`你 > ` 重新出现再发下一条真实指令。

## 安全提示

`dispatch_subagent` 默认只读，是本章刻意选择的安全默认值，但它不是新的安全机制——
子 Agent 调用工具时仍然要过 ch06 permissions 的 `before_tool` 这一关，该确认的还是
会确认，该拦截的还是会拦截。如果你显式给子 Agent 传了 `allowed_tools`（比如加上
`write_file`/`run_command`），它就获得了与主 Agent 同等的真实能力，请像对待主 Agent
一样谨慎对待这个决定——只在你信任的、且有版本管理（如 git）可回滚的目录里运行本程序。

## 预期 API 费用

一次典型的多步骤编排（如上方演示）会触发主 Agent 3~5 轮 + 子 Agent 2~3 轮模型调用，
每轮请求都携带各自的历史，合计消耗一万到数万 token。量级参考：用 `claude-sonnet-5`
（$3/百万输入 token、$15/百万输出 token）单次这样的编排约 0.02~0.08 美元；用 DeepSeek
等低价模型约为其十分之一到几十分之一（视缓存命中情况）。派生子 Agent 本身不额外收费——
它和主 Agent 用的是同一个 provider、同一种计费方式，只是多发起了几轮独立的请求；
学习本章把玩半小时，花费通常在几元人民币以内。
