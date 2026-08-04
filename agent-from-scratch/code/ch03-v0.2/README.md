# miniharness v0.2 —— 工具系统与扩展机制（第 03 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 03 章的完整可运行快照。
本章完成内核的最后一块拼图——**极简扩展 API**（`register(api)`，暴露 tools / hooks / commands
三个注册口），自此 `kernel/` 四文件**冻结**：后续每一章的能力（记忆、上下文压缩、权限、
subagent、MCP、trace）都以扩展形式长出来，内核不再改动。首个内置扩展包 `extensions/file-tools/`
提供 `edit_file` / `write_file` 两个写盘工具（见文末[安全提示](#安全提示)）。
零运行时依赖；内核四文件共约 820 行（剔除注释与空行后约 550 行实际代码，教学注释密集）。

```
main.ts                REPL 入口：加载扩展 → 读输入（/ 开头走命令表，其余交给 Agent）
kernel/                极简内核（本章后冻结）
├── llm.ts             多模型适配层（相对 ch02 仅新增 usage 透传——内核冻结前的最后一块拼图）
├── tools.ts           工具注册表：registerTool + 三个内置基础工具（本章由写死数组升级）
├── agent.ts           agent loop：本章在循环固定位置接入五个扩展切点（hook）
└── extensions.ts      扩展 API（本章新增）：register(api) → tools / hooks / commands
extensions/
└── file-tools/        首个内置扩展包（本章新增）：edit_file / write_file
    └── index.ts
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
npm start
```

常用兼容端点速查（以各平台文档为准）：

| 平台 | `LLM_BASE_URL` | `LLM_MODEL` 示例 |
|---|---|---|
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-plus` |
| 阿里 Qwen | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |

未配置时运行 `npm start` 不会报堆栈错误，而是打印上述两种方式的完整配置引导后退出。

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

把它加进 `main.ts` 的 `loadExtensions([...])` 数组即可生效——内核一行不用动。
五个 hook 切点（也是全部切点，内核冻结后不会再多）：

| 切点 | 时机 | 能做什么 | 后续哪章用它 |
|---|---|---|---|
| `session_start` | Agent 首次运行前（一次） | 向 system prompt 追加内容 | ch04 记忆 |
| `before_request` | 每次请求模型前 | 改写 / 压缩对话历史 | ch05 上下文工程 |
| `after_response` | 每次模型响应后 | 观测响应（只读） | ch09 trace |
| `before_tool` | 每次工具执行前 | 拦截调用 / 改写入参 | ch06 权限 |
| `after_tool` | 每次工具执行后 | 观测执行结果（只读） | ch09 trace |

REPL 里以 `/` 开头的输入走命令表（本地处理，不经过模型、不产生 API 费用），
内置 `/help` 可随时查看当前已注册的全部工具与命令。

另外，`llm.ts` 在内核冻结前补上了 token 用量透传：`LLMResponse` 带可选的 `usage` 字段
（`inputTokens` / `outputTokens` / `cacheReadTokens`，个别兼容端点可能不返回）。
`after_response` 钩子因此能拿到每轮的真实消耗——这是第 05 章判断压缩时机、
第 09 章 trace 与评测统计 token 消耗的数据来源。

## 示例对话

以下节选自一次真实运行记录（DeepSeek `deepseek-chat`，在一个两文件的迷你笔记项目里；
模型的措辞与工具调用顺序每次都会不同）：

```text
$ npm start

miniharness v0.2 —— 工具系统与扩展机制（模型：openai / deepseek-chat）
已加载扩展：file-tools。输入你的问题，/help 查看工具与命令，exit / quit 退出。

你 > /help

已注册工具（5 个）：
  read_file —— 读取指定路径的文本文件并返回内容，适合查看源代码、配置文件等
  list_files —— 递归列出目录下的文件与子目录（自动跳过 node_modules、.git 等），目录以 / 结尾
  run_command —— 在系统 shell 中执行一条命令，返回 stdout 与 stderr（30 秒超时）
  edit_file —— 对文本文件做精确修改：把文件中唯一出现的 old_string 整体替换为 new_string
  write_file —— 创建新文件，或用给定内容整体覆盖已有文件；父目录不存在时自动创建

已注册命令（1 个）：
  /help —— 列出已注册的工具与命令

你 > notes.js 里的 addNote 把新笔记加到了数组开头，请用最小改动改成追加到数组末尾
  ⚙ read_file {"path":"notes.js"}
  ⚙ edit_file {"path":"notes.js","old_string":"  notes.unshift({ text, time: new Date().toISOString() });","new_string":"  notes.push(...

搞定。`unshift` → `push`，新笔记现在会追加到数组末尾（即最新笔记在最下面）。

你 > exit
```

注意模型的动作顺序：先 `read_file` 拿到文件原文，再用**逐字符一致且唯一**的 `old_string`
发起 `edit_file`——这正是精确替换类编辑工具的标准用法（`old_string` 不存在或不唯一时，
工具会返回错误说明，模型会补足上下文后重试）。

## 安全提示

本章尚无权限确认层（第 06 章的主题），而快照里已经有**三个能改动你机器的工具**：
`run_command` 会在你的真实机器上执行模型给出的任意命令；`edit_file` / `write_file`
会直接修改、覆盖真实磁盘上的文件。请只在你信任的、且有版本管理（如 git）可回滚的
目录里运行本程序，不要让它处理来路不明的文件内容，也不要在生产机器上使用。
`run_command` 的工具描述中已提示模型谨慎操作，但这只是「君子约定」，不是硬约束——这正是
第 06 章要解决的问题。

## 预期 API 费用

一次典型问答会触发 2~5 轮模型调用，每轮请求都携带全部历史，消耗数千到上万 token。
量级参考：用 `claude-sonnet-5`（$3/百万输入 token、$15/百万输出 token）单次问答约
0.01~0.05 美元；用 DeepSeek 等低价模型约为其十分之一到几十分之一（视缓存命中情况）。学习本章把玩半小时，
花费通常在几元人民币以内；但请留意 MAX_TURNS 上限与输出截断都是为了防止意外烧钱而设。
另外，`/help` 这类 REPL 命令完全在本地执行，不消耗任何 token。
