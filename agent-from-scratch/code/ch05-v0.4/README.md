# miniharness v0.4 —— 上下文工程（第 05 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 05 章的完整可运行快照。
`kernel/` 四文件与 v0.3 **逐字节一致**，`extensions/file-tools/`、`extensions/memory/` 也**未改动一字**
——本章的新能力全部长在内核之外：新增 `extensions/context/`，做三件事：估算对话历史的 token
用量并用真实 usage 持续校准、estimated token 触及阈值时自动压缩历史（压缩算法可替换）、
观测 prompt cache 命中情况。`main.ts` 只做了「接进这一个扩展」的最小接线。零运行时依赖不变。

```
main.ts                    REPL 入口（本章仅改接线：引入 context 扩展，banner 升 v0.4）
prompts.ts                 system prompt 结构化组装（与 v0.3 逐字节一致，未改动）
AGENT.md                   示例项目记忆（与 v0.3 内容一致，仅版本号引用同步为 v0.4）
kernel/                    极简内核（已冻结，四文件与 v0.3 逐字节一致）
├── llm.ts                 多模型适配层（TokenUsage 在 ch03 定稿时已备好，本章开始真正用它）
├── tools.ts               工具注册表 + 三个内置基础工具
├── agent.ts               agent loop：五个扩展切点
└── extensions.ts          扩展 API：register(api) → tools / hooks / commands
extensions/
├── file-tools/            edit_file / write_file（与 v0.3 逐字节一致）
│   └── index.ts
├── memory/                项目记忆扩展（与 v0.3 逐字节一致）
│   └── index.ts
└── context/               上下文工程扩展（本章新增）
    ├── tokenizer.ts        token 估算（字符数 ÷ 系数）+ TokenCalibrator（用真实 usage 校准系数）
    ├── strategies.ts       CompressionStrategy 接口 + 默认「滑动窗口」压缩策略
    └── index.ts            接 before_request / after_response 钩子 + /context 命令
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

## Token 估算与自动压缩

`extensions/context/` 解决的问题：对话历史会无限增长（尤其是工具调用密集的长任务——
每次 `read_file` 的结果都会常驻在 `messages` 数组里），而模型的上下文窗口是有限的。
不压缩，长任务迟早会因为超出窗口而请求失败；不加分寸地乱砍，模型又会失去做决策
所需的关键信息。这个扩展把「估算」「何时压缩」「怎么压缩」拆成三块职责：

### 1. 估算（`tokenizer.ts`）

零运行时依赖意味着不能引入任何官方 tokenizer 库，只能按字符数粗估——`estimateHistoryChars`
统计 `messages` 数组里所有「看得见的文本」（text 块、tool_result 内容、tool_use 的 JSON 入参）
的字符总数，`estimateHistoryTokens` 再除以一个系数（默认每 token ≈ 3 字符）得到估算 token 数。

粗估必然有偏差，所以还需要**校准**：内核 `llm.ts` 在 ch03 定稿时已经把每次请求的真实
`usage`（`inputTokens` / `outputTokens` / 可选的 `cacheReadTokens`）透传出来，`TokenCalibrator`
用「这次估算发了多少字符」除以「官方说消耗了多少 input token」反推更准的系数，
再与旧系数做指数滑动平均——用得越多，估算就越准，而不是全程凭感觉硬编码一个数字。

### 2. 何时压缩、怎么压缩（`index.ts` + `strategies.ts`）

`index.ts` 挂在 `before_request` 钩子上：每次请求模型前，先估算当前对话历史的 token 数，
达到阈值（默认 `6000`，可用环境变量 `CONTEXT_TOKEN_THRESHOLD` 调整）才把 `messages` 交给
压缩策略处理。**阈值判断**（要不要压缩）与**压缩算法**（怎么压缩）刻意拆成两层：

```ts
// strategies.ts
export type CompressionStrategy = (input: CompressionInput) => ChatMessage[];
```

一个策略就是「给定当前历史，返回压缩后的新历史」的纯函数；认为不需要压缩时，原样
返回入参里的 `messages` 引用（`index.ts` 用 `===` 判断「策略认为不用动」）。默认实现
`createSlidingWindowStrategy()` 是「滑动窗口 + 早期消息折叠」：无条件保留最近几轮
完整对话，把更早的历史折叠成一条如实报告「省略了几条消息、几次工具调用」的摘要
消息——**不调用模型做真正的摘要**，因为那本身要再发一次请求（占轮次、花钱、还要
处理它自己的失败），对讲清楚「压缩是什么」是不必要的复杂度。真正的摘要式压缩
（Claude Code 的 `/compact` 就是这么做的）留作练习：换一个调用 `LLMProvider` 生成摘要的
策略实现，`CompressionStrategy` 这个接口一个字都不用改——这正是「策略可替换」要证明的事。

想用自己的压缩策略？不要用默认导出，改用具名的工厂函数自己组装：

```ts
import { createContextExtension, type CompressionStrategy } from "./extensions/context/index.js";

const myStrategy: CompressionStrategy = ({ messages }) => {
  // 你自己的压缩逻辑
  return messages;
};

const context = createContextExtension({ strategy: myStrategy, tokenThreshold: 20_000 });
```

### 3. `/context` 命令

随时查看当前估算系数、最近一次估算的历史 token 数、压缩阈值、已触发压缩次数，以及
最近一次的真实 usage（若端点返回了 `cacheReadTokens`，会一并显示）。

## prompt caching 实测

`extensions/context/index.ts` 还挂了一个 `after_response` 钩子：每次响应后检查
`usage.cacheReadTokens`——这是本轮命中 prompt cache、按打折价（甚至免费）计费的
input token 数。命中时打印一行灰色提示，把「缓存生效了」从抽象概念变成终端上
看得见的数字。

**本章的教学范围（重要边界）**：这里只**观测**缓存命中，不实现缓存本身。DeepSeek
等 OpenAI 兼容端点的 prompt cache 是端点自动生效的——重复的 system prompt / 对话前缀
命中即打折计费，你这边不用做任何配置，本扩展只是把「命中了多少」读出来给你看。
Anthropic 的显式 `cache_control` 需要把 `ChatRequest.system` 从字符串改成带缓存标记的
结构，会打破内核 `llm.ts` 的极简接口（`system` 保持 `string` 是内核冻结时的定稿口径）
——只讲原理、作延伸阅读，不在 miniharness 里实现。想深入了解，参见 Anthropic 官方
文档的 prompt caching 一节。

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

| 切点 | 时机 | 能做什么 | 哪章用它 |
|---|---|---|---|
| `session_start` | Agent 首次运行前（一次） | 向 system prompt 追加内容 | ch04 memory |
| `before_request` | 每次请求模型前 | 改写 / 压缩对话历史 | **本章 context（已用）** |
| `after_response` | 每次模型响应后 | 观测响应（只读） | **本章 context（已用，观测 usage）**；ch09 trace 还会用它记录更完整的调用轨迹 |
| `before_tool` | 每次工具执行前 | 拦截调用 / 改写入参 | ch06 权限 |
| `after_tool` | 每次工具执行后 | 观测执行结果（只读） | ch09 trace |

REPL 里以 `/` 开头的输入走命令表（本地处理，不经过模型、不产生 API 费用），
内置 `/help` 可随时查看当前已注册的全部工具与命令，本章新增 `/context`。

## 示例对话

以下节选自一次真实运行记录（DeepSeek 兼容端点）。为了在几轮内就能亲眼看到压缩
触发，运行前把阈值临时调低了（`CONTEXT_TOKEN_THRESHOLD=80`，生产场景应设成模型
上下文窗口的 70%~85%，见 `extensions/context/index.ts` 头部注释）；模型的措辞与
工具调用顺序每次都会不同：

```text
$ CONTEXT_TOKEN_THRESHOLD=80 npm start

miniharness v0.4 —— 上下文工程（模型：openai / deepseek-chat）
已加载扩展：file-tools、memory、context。输入你的问题，/help 查看工具与命令，exit / quit 退出。

你 > 依次读取 package.json、tsconfig.json、AGENT.md、README.md 这四个文件的内容，
每读一个都简单说一句它是干什么的，最后再列出当前目录下所有文件
  ✦ 已加载项目记忆 AGENT.md（396 字符），/memory 可查看
  ⧉ prompt cache 命中 1024/1189 input token（约 86%），这部分按打折价计费
  ⚙ read_file {"path":"package.json"}
  ⧉ prompt cache 命中 1152/1460 input token（约 79%），这部分按打折价计费
  ⚙ read_file {"path":"tsconfig.json"}
  ⧉ prompt cache 命中 1536/1692 input token（约 91%），这部分按打折价计费
  ⚙ read_file {"path":"AGENT.md"}
  ⧉ prompt cache 命中 1792/2040 input token（约 88%），这部分按打折价计费
  ⚙ read_file {"path":"README.md"}
  ⊙ 上下文压缩触发（第 1 次）：估算 5288 → 5031 token，消息数 9 → 7
  ⧉ prompt cache 命中 1024/4837 input token（约 21%），这部分按打折价计费
  ⚙ list_files {"path":"."}
  ⊙ 上下文压缩触发（第 2 次）：估算 5218 → 5016 token，消息数 9 → 7
  ⧉ prompt cache 命中 1024/4906 input token（约 21%），这部分按打折价计费

以上四个文件已读完，当前目录文件清单如下：
（……回答正文从略，模型正确总结了四个文件的用途并列出了目录……）

你 > exit
```

留意两个值得琢磨的细节：其一，压缩确实在长任务中途触发了两次（消息数从 9 条压到
7 条），而模型仍然正确完成了任务——这正是「保留最近几轮 + 折叠更早历史」要达到的
效果：忘掉细节，不忘当前任务；其二，压缩发生后**缓存命中率明显下降**（从 79%~91%
掉到 21%）——因为压缩改写了对话历史前缀，端点原本缓存的那份前缀不再匹配。这是
上下文工程里一个真实的权衡：压缩省下的是 token 预算，付出的代价之一是缓存命中率，
两者需要根据任务特点（会话通常有多长、重复请求多不多）自己权衡阈值高低。

## 安全提示

本章尚无权限确认层（第 06 章的主题），而快照里已经有**三个能改动你机器的工具**：
`run_command` 会在你的真实机器上执行模型给出的任意命令；`edit_file` / `write_file`
会直接修改、覆盖真实磁盘上的文件。请只在你信任的、且有版本管理（如 git）可回滚的
目录里运行本程序，不要让它处理来路不明的文件内容，也不要在生产机器上使用。

## 预期 API 费用

一次典型问答会触发 2~5 轮模型调用，每轮请求都携带全部历史，消耗数千到上万 token。
量级参考：用 `claude-sonnet-5`（$3/百万输入 token、$15/百万输出 token）单次问答约
0.01~0.05 美元；用 DeepSeek 等低价模型约为其十分之一到几十分之一（视缓存命中情况）。
本章的自动压缩不会降低单轮请求的计费方式，但能防止长任务的 token 消耗随轮数无限
堆高；prompt cache 命中的部分按打折价（DeepSeek 官方口径约为未命中价格的十分之一）
计费，是几乎「免费」的省钱手段。学习本章把玩半小时，花费通常在几元人民币以内；
默认压缩阈值 `6000` token 是为方便课堂演示调低的示例值，生产场景请按模型实际上下文
窗口的 70%~85% 设置（见 `extensions/context/index.ts` 头部注释）。
