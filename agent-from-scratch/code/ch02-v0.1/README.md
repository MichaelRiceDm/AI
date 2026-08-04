# miniharness v0.1 —— 最小 Agent Loop（第 02 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 02 章的完整可运行快照。
在第 01 章多模型适配层（`src/llm.ts`）的基础上，本章新增了 Agent 的心脏——**agent loop**，
以及三个基础工具。其中 `read_file` / `list_files` 是只读的；`run_command` 能在你的真实机器上
执行任意命令、并**不**只读——本章刻意不加任何权限确认（详见文末[安全提示](#安全提示)），
让你在第 06 章补上权限层时体会到它为什么必要。零运行时依赖，全部代码 500 余行。

```
src/
├── llm.ts     多模型适配层：Anthropic 消息语义为内部标准，OpenAI 兼容端点做双向转换（第 01 章产物）
├── tools.ts   工具系统：read_file / list_files / run_command + 注册表（本章新增）
├── agent.ts   Agent 类：请求模型 → 执行工具 → 回填结果 → 再决策 的循环（本章新增）
└── main.ts    readline REPL 入口（本章重写，第 01 章为单次请求演示脚本）
```

> 从 ch03 起快照会重组为 `kernel/ + extensions/` 结构并引入扩展机制，本章先用 `src/` 平铺，聚焦循环本身。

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

## 示例对话

以下是一次真实运行的记录（节选，略去 npm 的启动噪声行）：Windows 10 PowerShell 环境，
经 OpenAI 兼容端点接入 DeepSeek 的 `deepseek-chat`。模型的措辞与工具调用顺序每次都会不同；
若配置的是 Anthropic 官方 API，首行会显示 `anthropic / claude-sonnet-5`。

```text
> miniharness@0.1.0 start
> tsx src/main.ts

miniharness v0.1 —— 最小 Agent Loop（模型：openai / deepseek-chat）
输入你的问题，exit / quit 退出。

你 > 这个项目的入口文件是哪个，它做了什么？
  ⚙ list_files {"path":"."}
  ⚙ read_file {"path":"package.json"}
  ⚙ read_file {"path":"src/main.ts"}

## 入口文件：`src/main.ts`

项目的入口文件是 **`src/main.ts`**（`package.json` 中 `"start": "tsx src/main.ts"` 也指明了这一点）。

### 它做了什么？

`main.ts` 是一个**简洁的 REPL（交互式循环）**，只做三件事：

1. **初始化** — 通过 `createProvider()` 创建 LLM 提供商，然后实例化一个 `Agent`（传入系统提示词）。
2. **进入交互循环** — 从终端读取用户输入 → 交给 `agent.run(input)` 处理 → 打印回复 → 等待下一条输入。`exit` 或 `quit` 退出。
3. **错误兜底** — API key 缺少或网络抖动等异常不会直接崩掉进程，而是打印友好提示后继续对话。

代码本身刻意保持"薄"，对话管理和工具调用的全部逻辑都委托给了 `src/agent.ts` 和 `src/tools.ts`。

你 > src 目录下一共有几个 .ts 文件？
  ⚙ list_files {"path":"src"}

`src` 目录下共有 **4 个** `.ts` 文件：

1. `agent.ts`
2. `llm.ts`
3. `main.ts`
4. `tools.ts`

你 > exit
```

灰色的 `⚙` 行就是 agent loop 在工作：模型每提议一次工具调用，Harness 执行后把结果回填，模型再决策——上面第一问就连走了三轮工具调用才开口作答。

## 安全提示

`run_command` 会在**你的真实机器**上执行模型给出的任意命令，本章尚未引入权限确认层
（第 06 章的主题）。请只在你信任的目录里运行本程序，不要让它处理来路不明的文件内容，
也不要在生产机器上使用。`run_command` 的工具描述中已提示模型避免破坏性操作，但这只是「君子约定」，
不是硬约束——这正是第 06 章要解决的问题。

## 预期 API 费用

一次典型问答会触发 2~5 轮模型调用，每轮请求都携带全部历史，消耗数千到上万 token。
量级参考：用 `claude-sonnet-5`（$3/百万输入 token、$15/百万输出 token）单次问答约
0.01~0.05 美元；用 DeepSeek 等低价模型约为其十分之一到几十分之一（视缓存命中情况）。学习本章把玩半小时，
花费通常在几元人民币以内；但请留意 MAX_TURNS 上限与输出截断都是为了防止意外烧钱而设。
