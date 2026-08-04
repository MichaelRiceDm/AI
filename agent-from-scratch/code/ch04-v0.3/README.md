# miniharness v0.3 —— System Prompt 与记忆（第 04 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 04 章的完整可运行快照。
这是**内核冻结后的第一个版本**：`kernel/` 四文件与 v0.2 **逐字节一致**，`extensions/file-tools/`
也未动一字。本章的两项新能力全部长在内核之外——`prompts.ts` 把 system prompt 抽成按行为
分节的结构化组装（身份定位 / 工具使用原则 / 安全约束 / 回答风格）；`extensions/memory/`
用 `session_start` 钩子 + `/memory` 命令实现 **AGENT.md 项目记忆**。这正是第 03 章立下的
规矩第一次兑现：新能力，零内核改动。零运行时依赖不变。

```
main.ts                REPL 入口（本章仅改接线：引入 prompts.ts 与 memory 扩展，banner 升 v0.3）
prompts.ts             system prompt 结构化组装（本章新增）：分节常量 + buildSystemPrompt()
AGENT.md               示例项目记忆（本章新增）：在本目录 npm start 即可体验记忆注入
kernel/                极简内核（已冻结，四文件与 v0.2 逐字节一致）
├── llm.ts             多模型适配层
├── tools.ts           工具注册表 + 三个内置基础工具
├── agent.ts           agent loop：五个扩展切点
└── extensions.ts      扩展 API：register(api) → tools / hooks / commands
extensions/
├── file-tools/        edit_file / write_file（与 v0.2 逐字节一致）
│   └── index.ts
└── memory/            项目记忆扩展（本章新增）：AGENT.md 加载 + /memory 命令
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

## System prompt 的分节组装

第 03 章的 `SYSTEM_PROMPT` 是 `main.ts` 里的一个五行常量；本章把它搬进 `prompts.ts`，
按「各管哪种行为」分成四节，由 `buildSystemPrompt()` 组装：

| 分节 | 管什么 | 改它会发生什么 |
|---|---|---|
| 身份定位 | Agent 是谁、在哪干活、有什么能力 | 模型对「自己能做什么」的认知随之改变 |
| 工具使用原则 | 什么时候动手、先取证再回答 | 直接影响幻觉率与工具调用习惯 |
| 安全约束 | 给危险动作划线（君子约定） | 影响模型的自我克制程度，但**没有强制力**（硬约束见第 06 章） |
| 回答风格 | 语言与详略 | 想换回答语言 / 输出格式，改这一节就够 |

内容与 v0.2 语义保持一致（第 04 章正文的对比实验以此为基线），仅有两处刻意变化，
均在 `prompts.ts` 头部注释中说明：新增显式的「安全约束」节（语义原本藏在 `run_command`
的工具 description 里）、各节加了 `##` 小标题（与记忆片段的标题同款）。

## 项目记忆（AGENT.md）

`extensions/memory/` 让 miniharness 拥有跨会话的**项目记忆**——原理与 Claude Code 的
CLAUDE.md、社区通行的 AGENTS.md 规范同款：一个躺在项目里的普通 Markdown 文件，
每次会话开始时注入 system prompt。使用规则：

- **查找路径**：当前工作目录下的 `AGENT.md`（记忆属于项目、跟着目录走）；
- **生效时机**：会话开始（你**第一次向模型提问**）时读取一次并注入 system prompt，
  终端会打印一行灰色的 `✦ 已加载项目记忆` 提示；
- **修改后重启生效**：记忆只在会话开始时读取一次，运行中创建或修改 `AGENT.md`
  不会生效——重启 `npm start` 即可，本框架不做热重载；
- **`/memory` 命令**：随时查看本会话注入了什么（没有注入时会给出查找路径与生效规则）；
- **边界情况**：文件不存在时静默跳过（这是常态、不是错误）；空文件视同没有；
  读取失败（权限等）打印警告后跳过，不影响会话；超过 8000 字符截断注入。

本快照自带一份示例 `AGENT.md`（约定「回答第一行先给一句话结论」等），在本目录
`npm start` 后随便问一个问题即可看到记忆生效；不想要它时删除该文件后重启即可。
写给 AGENT.md 的内容会**常驻 system prompt、每轮请求都计费**，宜精不宜长。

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
本章的 memory 扩展就是这么做的，它还演示了注册口可以**组合使用**（hook + command
共享模块级状态）。五个 hook 切点（也是全部切点，内核冻结后不会再多）：

| 切点 | 时机 | 能做什么 | 哪章用它 |
|---|---|---|---|
| `session_start` | Agent 首次运行前（一次） | 向 system prompt 追加内容 | **本章 memory（已用）** |
| `before_request` | 每次请求模型前 | 改写 / 压缩对话历史 | ch05 上下文工程 |
| `after_response` | 每次模型响应后 | 观测响应（只读） | ch09 trace |
| `before_tool` | 每次工具执行前 | 拦截调用 / 改写入参 | ch06 权限 |
| `after_tool` | 每次工具执行后 | 观测执行结果（只读） | ch09 trace |

REPL 里以 `/` 开头的输入走命令表（本地处理，不经过模型、不产生 API 费用），
内置 `/help` 可随时查看当前已注册的全部工具与命令，本章新增 `/memory`。

## 示例对话

以下节选自一次真实运行记录（DeepSeek `deepseek-chat`，在一个放了 `AGENT.md` 的迷你
笔记项目里；该 `AGENT.md` 约定「回答第一行以『结论：』开头」「代码注释一律中文」。
模型的措辞与工具调用顺序每次都会不同）：

```text
$ npm start

miniharness v0.3 —— System Prompt 与记忆（模型：openai / deepseek-chat）
已加载扩展：file-tools、memory。输入你的问题，/help 查看工具与命令，exit / quit 退出。

你 > removeNote 是怎么处理越界序号的？
  ✦ 已加载项目记忆 AGENT.md（155 字符），/memory 可查看
  ⚙ read_file {"path":"notes.js"}

结论：`removeNote` 通过 `index < 1 || index > notes.length` 判断序号是否越界，如果越界则打印提示信息并直接 `return`，不会修改数据。
（……展开说明从略……）

你 > /memory

本会话已注入以下项目记忆（修改 AGENT.md 后重启生效）：

## 项目记忆（来自 AGENT.md）
以下是用户为当前项目立下的长期约定，回答与操作时请始终遵循：
（……AGENT.md 全文从略……）

你 > exit
```

注意两处记忆生效的痕迹：首次提问触发 `session_start`，灰色 `✦` 行提示记忆已注入；
回答第一行出现了 `AGENT.md` 里约定的「结论：」前缀——这不是模型的默认习惯，而是
记忆调教出来的行为。也请记住它只是「大概率遵守的君子约定」：同一会话里模型偶尔
仍会漏掉前缀，这正是 system prompt 类指令非确定性的日常形态。

## 安全提示

本章尚无权限确认层（第 06 章的主题），而快照里已经有**三个能改动你机器的工具**：
`run_command` 会在你的真实机器上执行模型给出的任意命令；`edit_file` / `write_file`
会直接修改、覆盖真实磁盘上的文件。请只在你信任的、且有版本管理（如 git）可回滚的
目录里运行本程序，不要让它处理来路不明的文件内容，也不要在生产机器上使用。
system prompt 的「安全约束」节已提示模型谨慎操作，但这只是「君子约定」，不是硬约束
——这正是第 06 章要解决的问题。另外注意：`AGENT.md` 的内容会原样注入 system prompt，
请同样只使用你信任的记忆文件。

## 预期 API 费用

一次典型问答会触发 2~5 轮模型调用，每轮请求都携带全部历史，消耗数千到上万 token。
量级参考：用 `claude-sonnet-5`（$3/百万输入 token、$15/百万输出 token）单次问答约
0.01~0.05 美元；用 DeepSeek 等低价模型约为其十分之一到几十分之一（视缓存命中情况）。学习本章把玩半小时，
花费通常在几元人民币以内；但请留意 MAX_TURNS 上限与输出截断都是为了防止意外烧钱而设。
`AGENT.md` 记忆会常驻 system prompt、每轮计费（本章扩展已设 8000 字符截断上限）。
另外，`/help`、`/memory` 这类 REPL 命令完全在本地执行，不消耗任何 token。
