# miniharness v0.0 —— 与模型对话（第 01 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 01 章的完整可运行快照，
也是 miniharness 的第一行代码。本章打通两件事：**Messages API**（与模型对话的通道，
经多模型适配层 `src/llm.ts` 同时支持 Anthropic 官方 API 与 OpenAI 兼容端点）和
**tool use 协议**（模型只输出「调用提议」，执行与回填全由 Harness 完成——本章由你手动扮演这个 Harness）。
零运行时依赖。

```
src/
├── llm.ts     多模型适配层：Anthropic 消息语义为内部标准，OpenAI 兼容端点做双向转换（本章产物，第 02 章起沿用不动）
└── main.ts    单次请求演示脚本：纯文本一问一答 + 手动走一遍 tool use 协议（第 02 章将重写为 REPL）
```

> `main.ts` 不是交互程序：`npm start` 跑一遍、打印两段演示的全过程后即退出。
> 本章手动执行工具、手动回填结果；第 02 章把这套手动流程封装为 **agent loop**，Agent 从此自己转起来。

## 运行步骤

前置要求：Node.js 20 或更高版本（Node 20+ 自带原生 `fetch`）。

```bash
# 1. 安装开发依赖（只有 typescript / tsx / @types/node，运行时零依赖）
npm install

# 2. 配置模型接入（二选一，见下节）

# 3. 运行演示（在本目录下运行——演示二会读取本目录的 package.json）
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

## 运行效果

以下是一次真实运行的逐字记录（DeepSeek `deepseek-chat`，Windows 本机采集）。模型的措辞与 tool_use 块的 id 每次运行都会不同：

```text
> miniharness@0.0.0 start
> tsx src/main.ts

miniharness v0.0 —— 与模型对话（模型：openai / deepseek-chat）

═══ 演示一：纯文本一问一答 ═══

发送 user 消息：用一两句话回答：AI Agent 和普通聊天机器人的区别是什么？

模型回复（stopReason = end_turn）：
AI Agent（智能体）的核心区别在于它具备**自主规划、执行任务和使用工具**的能力，能主动分解复杂目标并调用外部资源（如API、数据库）去完成闭环操作；而普通聊天机器人只依赖预设规则或大模型进行被动问答，无法独立决策和采取实际行动。

═══ 演示二：tool use 协议手动走一遍 ═══

发送 user 消息：请读取 package.json，告诉我这个项目的名字和启动命令。

── 第 1 步：带上工具定义发起请求 ──
模型停止生成，stopReason = tool_use —— 它在等我们执行工具：
  tool_use 块  id=call_00_U6JS2cxrZcaD3Pr9sHt47229  name=read_file  input={"path":"package.json"}

── 第 2 步：手动执行工具（模型只提议，执行的是我们）──
  已读取 package.json（406 字符）

── 第 3 步：把 tool_result 以 user 角色回填，再次请求 ──
最终回答（stopReason = end_turn）：
根据 `package.json` 文件：

- **项目名称**：`miniharness`
- **启动命令**：`npm start`（对应脚本 `"start": "tsx src/main.ts"`）

刚才第 1~3 步的抄写与回填，你就是 Harness 本身。第 02 章把这套流程写成循环，交给代码去转。
```

> 换用方式一（Anthropic）时，横幅会显示 `anthropic / claude-sonnet-5`，tool_use 块的 id 形如 `toolu_…`——上面 `call_…` 风格的 id 是 DeepSeek 经 OpenAI 兼容适配层返回的。

核心认知只有一句：**模型从不执行任何东西**——它输出的 `tool_use` 块只是一份结构化的
「调用提议」；真正读文件、把 `tool_result` 按 `tool_use_id` 配对回填的，是 Harness（此刻是你）。

## 与第 02 章的衔接

本快照的 `src/llm.ts` 会被第 02 章快照（`code/ch02-v0.1`）原封不动地沿用——它是贯穿全课程的
多模型适配层。第 02 章新增 `agent.ts`（agent loop）与 `tools.ts`（三个基础工具），并把本章的
`main.ts` 从单次请求脚本重写为 readline REPL：你在本章手动做的「提议→执行→回填」，
从下一章起由循环自动完成。

## 预期 API 费用

跑一遍演示共发起 3 次模型调用（演示一 1 次、演示二 2 次），合计消耗数千 token。
量级参考：用 `claude-sonnet-5`（$3/百万输入 token、$15/百万输出 token）单次完整运行约
0.01 美元以内；用 DeepSeek 等低价模型约为其十分之一到几十分之一（视缓存命中情况）。
反复运行把玩，花费也在几角人民币量级。
