# miniharness v1.0 · coding —— 代码编程专精方向（第 10 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 10 章
（高级篇 · 方向一）的完整可运行快照。它回答一个问题：**拿到冻结的 v1.0 通用基座，
怎么把它「产品化」成一个特定方向的 Agent？** 本章的样本是「代码编程专精」。

做法是**只增不改**：`kernel/` 四文件与 `extensions/` 下七个既有扩展**逐字节未动**
（D20 内核冻结继续成立），`package.json` 版本号仍是 **1.0.0**（高级篇不递增框架版本，
在 v1.0 基座上做方向演化），也**没有引入任何新的运行时依赖**（`dependencies` 仍然只有
第 08 章为对接 MCP 协议引入的 `@modelcontextprotocol/sdk` 这一个，守住 D21 叙事）。
新增的一切都装在 `directions/coding/` 这个方向包里：

1. **`code-search/`**：`grep`（正则搜内容）+ `glob`（按文件名模式找文件）两个工具，
   **纯 Node/JS 实现**，不引入 ripgrep / fast-glob 等任何外部库；
2. **`verify-loop/`**：验证循环，用**两条不同的路**实现「改完就自查」——路 A 是一个
   `run_checks` 工具（模型自觉），路 B 是一个 `before_request` hook（制度强制），
   正文会拿它们做对比；
3. **`project-context/`**：会话开始自动注入「项目画像」（目录树 + 技术栈），并新增
   `/init` 命令扫库生成 `CODING.md` 草稿（对应 Claude Code 的 `CLAUDE.md` + `/init`）；

外加一个**方向专用入口** `directions/coding/main.ts`（`npm run start:coding`）把 v1.0
基座与这三个方向扩展组装起来，一个**待修 bug 的迷你 TS 项目** `demo-project/` 作端到端
演示目标，以及 `evals/` 里**新增的一类 coding 评测任务**。

```
main.ts                    通用 REPL 入口（与 ch09 逐字节一致，未改动）
prompts.ts                 通用 system prompt（与 ch09 逐字节一致，未改动）
AGENT.md                   示例项目记忆（本章：补一句 ch10 方向说明）
kernel/                    极简内核（已冻结，四文件与 ch09 逐字节一致）
extensions/                七个基座扩展（file-tools/memory/context/permissions/subagent/mcp/trace，均与 ch09 逐字节一致）
directions/                【本章新增】方向包目录：把基座产品化为某个方向的 Agent
└── coding/                方向一：代码编程专精
    ├── main.ts             方向专用入口：v1.0 基座 + 下面三个方向扩展（不加载 mcp）
    ├── prompt.ts           在通用 system prompt 上叠加「检索优先 / 改完就自查」两节
    ├── code-search/
    │   └── index.ts        grep + glob 工具（纯 JS：目录遍历 + RegExp + 极简 glob→正则）
    ├── verify-loop/
    │   ├── checks.ts       读 package.json 的 scripts 跑 typecheck/test/lint 的核心逻辑
    │   └── index.ts        两条路：run_checks 工具（路 A）/ before_request 自动注入（路 B）
    └── project-context/
        └── index.ts        session_start 注入项目画像 + /init 生成 CODING.md
demo-project/              【本章新增】待修 bug 的迷你 TS 购物车库（端到端 demo 目标）
evals/                     评测脚本 + fixture（本章：新增 coding 类 2 个任务，共 16 个）
├── tasks/coding.ts         代码编程类任务（grep 定位 → 修 → verify.js 红转绿）
├── fixtures/coding-grep-pad/    症状在 clock.js、根因在 pad.js 的跨文件 bug
├── fixtures/coding-grep-rate/   常量写错、跨文件被引用的 bug
└── runner/harness.ts       本章：coding 类任务额外加载 code-search + verify-loop
```

## 运行步骤

前置要求：Node.js 20 或更高版本。

```bash
npm install          # 依赖与 ch09 完全一致，本章没有引入任何新的运行时依赖
npm run typecheck    # 类型检查（含 directions/，不产出文件）
npm start            # 通用 REPL 入口（含 MCP，与前几章一致）
npm run start:coding # 方向专用入口：代码编程专精 Agent（不含 MCP，多了三个方向扩展）
npm run demo         # 在 demo-project 里启动方向 Agent，动手修那个待修 bug
npm run eval         # 跑全部 16 个评测任务（含新增的 2 个 coding 任务）
```

`npm run start:coding` 与 `npm start` 是**并列**的两个入口：前者用方向 system prompt、
装配三个方向扩展、换一份对 grep/glob 更友好的权限规则表，且有意不加载 mcp（一个聚焦
本地写代码的方向用不到 npx 拉起 filesystem server 的启动负担）；后者是通用入口，一切照旧。
想要 MCP 能力就用 `npm start`。

> **REPL 入口面向交互式使用**：`echo "…" | npm run demo` 这类**管道驱动不受支持**——
> readline 会在扩展加载期间把管道输入读干，Agent 打完启动横幅就直接退出了。
> 需要非交互地批量跑，请用 `npm run eval`。

## 模型接入配置

与前几章完全一致，通过 4 个环境变量选择模型：

| 变量 | 说明 |
|---|---|
| `LLM_PROVIDER` | `anthropic` 或 `openai`（后者指一切 OpenAI 兼容端点） |
| `LLM_API_KEY` | 对应平台的 API Key |
| `LLM_BASE_URL` | 端点地址（Anthropic 默认官方地址；OpenAI 兼容端点通常必填） |
| `LLM_MODEL` | 模型名（Anthropic 默认 `claude-sonnet-5`；OpenAI 兼容端点必填） |

以 DeepSeek（课程推荐的默认模型）为例：

```bash
export LLM_PROVIDER=openai
export LLM_API_KEY=sk-xxxxxxxx
export LLM_BASE_URL=https://api.deepseek.com/v1
export LLM_MODEL=deepseek-chat
```

PowerShell 请改用 `$env:LLM_PROVIDER = "openai"` 语法；Anthropic 官方 API 与
智谱 GLM / 阿里 Qwen 等其他兼容端点的完整示例见 ch08 README，配置方式逐章未变。
验证循环走哪条路由环境变量 `VERIFY_MODE` 控制（`tool` | `hook` | `both`，默认 `tool`）。

## 三个方向扩展

### 1. code-search：为什么给结构化的 grep/glob，而不是让模型 run_command 手搓

`grep` 返回固定格式的「文件:行号:命中行」，`glob` 按 `src/**/*.ts` 这样的模式返回文件列表。
两个都用**纯 JS**实现（目录遍历 + `RegExp` + 极简 glob→正则），不依赖任何外部库。为什么不
直接让模型 `run_command` 跑 `grep -rn`？三个理由：

- **跨平台**：Windows 没有 `grep`，PowerShell 的 `Select-String` 语法又完全不同——结构化
  工具把「查找」的接口统一了，模型不必猜自己跑在什么 shell 上；
- **可截断**：手搓命令的输出没有上限，一次 `node_modules` 递归搜索就能打爆上下文。这里对
  **结果条数**（默认 100、上限 300）、**单行宽度**（300 字符）、**总字符数**（8000）三重设限；
- **输出稳定**：`文件:行号:命中行` 是固定契约，模型每次拿到的格式都一样，好解析、好定位。

**设计原则「契约稳定、引擎可换」（D22 ⑦）**：工具的 `input_schema` 与返回文本格式是对
模型的**契约**，一旦发布就不该改；底层怎么遍历、怎么匹配，全是**实现细节**，收敛在
`index.ts` 的两个 `run` 函数内部（以及它俩共用的那一个 `walkFiles`）。本章交付的是纯 JS
「教学版」引擎；日后想换成 ripgrep 这类高性能引擎，只需重写 `run` 内部——契约、内核、其余
扩展、system prompt 全部零改动（见文末「延伸练习」）。

### 2. verify-loop：验证循环的两条路

一个编程 Agent 光会改代码还不够，改完得自己验一遍、看到红灯接着修。本扩展把「改完就验」
用**两条路**实现出来，供对比：

| | 路 A｜`run_checks` 工具 | 路 B｜`before_request` hook |
|---|---|---|
| 机制 | 给模型一件新「手」，靠 system prompt 引导「改完就调 `run_checks` 自查」 | Harness 追踪「上一轮改没改过文件」，改过就在下次请求模型前**自动**跑校验、把结果**注入对话历史** |
| 性格 | 模型自觉：灵活，可自行决定何时验、验哪几项；但**可能偷懒不验** | 制度强制：模型想躲都躲不掉、必须直面红灯；但**可能过度**（明知没必要也照验） |
| 启用 | `VERIFY_MODE=tool`（默认） | `VERIFY_MODE=hook` |

两条路读的是同一份核心逻辑 `checks.ts`（读 `package.json` 的 `scripts`，跑其中的
`typecheck`/`test`/`lint`，结构化返回成败 + 失败摘要），区别只在「谁在什么时候调它」。

**一个必须点明的架构约束**：验证结果要让模型看到、必须**注入对话历史**。五个 hook 切点里
只有 `before_request`（可替换整段历史）和 `before_tool`（可拦截/改写单次调用）能改写发给
模型的内容；`after_tool` 是**纯观测切点**，它的返回值被内核忽略（见 `kernel/extensions.ts`
的 `runAfterTool`）——拿它记账可以，靠它注入内容**不行**。所以路 B 的分工是刻意的、也在
代码结构上体现出来：`after_tool` 只负责「观测」（记下「上一轮改过文件」这个布尔标志），
`before_request` 才负责「注入」。想把注入写进 `after_tool` 是写不出来的，这个限制本身就是
本章要讲清楚的点。

### 3. project-context：项目画像与 /init

- **`session_start`**：会话一开始，自动把「项目画像」（一棵有界的目录树 + `package.json` 的
  技术栈/脚本）注入 system prompt，让模型开口第一句话就大致知道「这是个什么项目、有哪些
  代码、能跑哪些命令」，不必每次都从 `list_files` 一层层摸索。它与 ch04 的 `memory` 扩展
  互补：`memory` 注入的是**用户手写**的长期约定（`AGENT.md`），本扩展注入的是 **Agent 自己
  读出来**的结构画像。
- **`/init` 命令**：扫一遍项目，生成一份 `CODING.md` 草稿（项目结构 + 技术栈 + 约定占位），
  对应 Claude Code 的 `CLAUDE.md` + `/init`——把「项目画像」从「只活在本次会话」沉淀成
  「留在仓库里、下次能被 `memory` 直接读」的长期记忆。已存在则不覆盖。

## 端到端 demo：真实运行记录

`demo-project/` 是一个**故意留了一个 bug** 的迷你 TS 购物车库：`cartTotal` 累加小计时漏乘了
数量（`subtotal += item.price` 少了 `* item.qty`），导致 `npm run test` 失败（`typecheck`
本身是绿的）。任务就是让 Agent 走完「grep 定位 → edit_file 修 → 验证循环转绿」的全链路。

下面是一次**真实运行记录**（`deepseek-chat`，验证循环走**路 A**）。为便于无人值守采集，
记录时把权限确认设为自动放行（终端里以 `⚠ … 自动放行 y` 标出）；你自己交互式跑
`npm run demo` 时，会在 `edit_file` 前停下来问你 `y/N`。工具调用里的路径都是项目内相对
路径（如 `src/cart.ts`）：

```text
miniharness v1.0 · coding —— 代码编程专精方向（模型：openai / deepseek-chat）
已加载扩展：trace、file-tools、memory、context、permissions、subagent、code-search、verify-loop、project-context。验证循环模式：tool。

你 > demo-shop 项目的 npm run test 失败了：购物车结算把金额算小了。请先用 grep 搜索 subtotal，找到累加小计的代码在哪个文件、哪一行，判断 bug 所在，修复它，再用 run_checks 确认 typecheck 与 test 都转绿，最后简要说明你改了什么。

  ⌂ 已注入项目画像（目录树 + package.json 技术栈），/init 可生成 CODING.md
  ⚙ grep {"pattern":"subtotal"}
  ⚙ read_file {"path":"src/cart.ts"}
  ⚙ read_file {"path":"src/money.ts"}
  ⚙ read_file {"path":"src/discount.ts"}
  ⚙ read_file {"path":"test/cart.test.ts"}
  ⚙ edit_file {"path":"src/cart.ts","old_string":"    // BUG：...\n    subtotal += item.price;","new_string":"    subtotal += item.price * item.qty;"}
  ⚠ 需要确认：edit_file（本次采集自动放行 y）
  ⚙ run_checks {}
  ✔ 已运行项目校验（typecheck:绿 test:绿）

全部通过 ✅

## 修改说明
**文件**：src/cart.ts
**问题**：累加小计时 `subtotal += item.price` 漏乘了 item.qty，多件同款商品被当成 1 件计费。
**修复**：改为 `subtotal += item.price * item.qty`，按「单价 × 数量」正确累加。
修正后 typecheck 和 test 均转绿，无需其他改动。

—— /trace ——
会话开始：2026-07-24T07:29:04.781Z
总轮数（模型请求-响应往返次数，含子 Agent 内部轮次）：5
工具调用：7 次（失败 0 次）
token 消耗：input=15651 output=564 cacheRead=12160

工具调用明细：
  [轮 1] ✓ grep（4ms）{"pattern":"subtotal"}
  [轮 2] ✓ read_file（1ms）{"path":"src/cart.ts"}
  [轮 2] ✓ read_file（0ms）{"path":"src/money.ts"}
  [轮 2] ✓ read_file（1ms）{"path":"src/discount.ts"}
  [轮 2] ✓ read_file（0ms）{"path":"test/cart.test.ts"}
  [轮 3] ✓ edit_file（4ms）{"path":"src/cart.ts", ...}
  [轮 4] ✓ run_checks（811ms）{}
```

`grep subtotal` 一步定位到 `src/cart.ts`，`edit_file` 精确替换那一行，`run_checks` 自查
`typecheck`/`test` 双绿收尾——正是 D22 ④ 要还原的链路。（注意 trace 里的 `cacheRead=12160`：
ch05 的 prompt cache 观测能力在方向 Agent 里照常生效，方向扩展没有、也不需要碰它。）

### 对比：验证循环走「路 B（hook）」

同一个项目，改成 `VERIFY_MODE=hook`，并且**不在指令里要求模型自查**，看 Harness 如何强制：

```text
你 > demo-shop 的 src/cart.ts 里 cartTotal 把多件商品当成一件算了，漏乘了数量。请修复这个 bug。

  ⌂ 已注入项目画像（目录树 + package.json 技术栈），/init 可生成 CODING.md
  ⚙ read_file {"path":"src/cart.ts"}
  ⚙ edit_file {"path":"src/cart.ts","old_string":"    // BUG：...\n    subtotal += item.price;","new_string":"    subtotal += item.price * item.qty;"}
  ⚠ 需要确认：edit_file（本次采集自动放行 y）
  ✔ 检测到上一轮有文件改动，已自动运行校验并注入结果（绿灯）

Bug 已修复，所有校验通过。
（说明：改为 subtotal += item.price * item.qty，按「单价 × 数量」正确累加。）
```

模型这次**没有**调用 `run_checks`——但 Harness 在下一次请求模型前**自己**跑了校验、把结果
作为一条消息注入了历史（那行 `✔ 检测到上一轮有文件改动…`）。假如模型的这次修复不完整、
校验是红灯，注入的红灯就会逼它继续修。这就是路 B 相对路 A 的价值：不依赖模型自觉。
（也顺带印证了那个约束：这次自动校验发生在 `before_request` 里、不是模型的一次工具调用，
所以它**不出现在 `/trace` 的工具调用明细里**——trace 只记模型经 `before_tool`/`after_tool`
发起的调用。）

## coding 评测任务

`evals/` 在 ch09 的三类（qa/modify/behavior，14 个）之上，新增了一类 **coding 任务**（2 个），
与 ch09 评测体系一脉相承——机判优先、完全确定（`verify.js` 红→绿），不引入 LLM-as-judge：

| 分类 | 任务 id | bug 形态 | 断言方式 |
|---|---|---|---|
| coding | `coding-grep-pad` | 症状在 `clock.js`、根因在 `pad.js` 的跨文件补零 bug | `verify.js` 红→绿；并记录是否用了 grep/glob |
| coding | `coding-grep-rate` | 常量 `CENTS_PER_DOLLAR` 写错、被多个文件引用 | 同上 |

这两个 fixture 刻意让「症状在一个文件、根因在另一个文件」，逼 Agent 先用 `grep` 顺着符号名
跨文件定位、再动手修。**跑这一类任务时，`evals/runner/harness.ts` 会按类别额外加载
`code-search` 与 `verify-loop`（tool 模式）两个方向扩展**（其余三类的扩展装配与 ch09
逐字节一致、行为不受影响），这样 grep/glob/run_checks 才在评测里可用。判分核心是红→绿
（确定），grep/glob 是否真的用上则记进 detail 供人核对、不作为通过与否的硬条件（避免因
模型偶尔改用 `read_file` 直接定位而误判失败）。

### 真实跑分结果

一次真实全量跑分（`deepseek-chat`，16 个任务），成功率 **16/16（100%）**，远超 D16 的
「≥ 80%」发布线；两个新 coding 任务均通过，且均确实用 grep/glob 跨文件定位了根因：

```text
miniharness evals —— 共 16 个任务，模型：deepseek-chat
...（前 14 个任务全部 ✓ PASS，与 ch09 一致，此处省略）...

✓ PASS [coding] coding-grep-pad —— grep 定位并修复跨文件的补零 bug
      coding-grep-pad：verify.js 由红转绿（exitCode 1 → 0），并用 grep/glob 跨文件定位了根因
      轮数 5，工具调用 6（失败 0），token input=13028 output=468，耗时 6.5s

✓ PASS [coding] coding-grep-rate —— grep 定位并修复写错的换算常量
      coding-grep-rate：verify.js 由红转绿（exitCode 1 → 0），并用 grep/glob 跨文件定位了根因
      轮数 5，工具调用 5（失败 0），token input=12867 output=428，耗时 5.6s

————————————————————————————————————————————————————————————
成功率：16/16（100.0%）
累计轮数：62；累计 token：input=115266 output=4108
费用预估：约 $0.0356 美元（按 deepseek-chat 官方单价的粗略估算，未计入 prompt cache 折扣）
达标：成功率 ≥ 80%，满足 v1.0 发布线（D16）
```

单跑某个任务：`npm run eval -- coding-grep-pad`（加 `-- --verbose` 看子进程完整输出）。

## 内核冻结与零新增依赖：本章的硬承诺

- **内核逐字节冻结**：`kernel/agent.ts`/`extensions.ts`/`llm.ts`/`tools.ts` 与 ch09 完全一致，
  D20 冻结继续成立。三个方向扩展全部长在既有的注册口（tools / hooks / commands）上，没有
  为「编程方向」新增任何 hook 类型或改动内核一行。`extensions/` 下七个基座扩展、`main.ts`、
  `prompts.ts` 也逐字节未改。
- **零新增运行时依赖**：`package.json` 的 `dependencies` 仍然只有 `@modelcontextprotocol/sdk`
  一个（ch08 为对接 MCP 协议引入的全课程唯一例外）。grep/glob 是纯 JS，`run_checks` 用 Node
  内置 `child_process`——守住 D21「MCP 是唯一计划内运行时依赖」这条叙事。
- **版本号仍是 1.0.0**：高级篇不递增框架版本，方向章是在 v1.0 基座上做产品化，而非发布新基座。

## 延伸练习：把 grep/glob 升级到高性能搜索引擎（如 ripgrep）

本章的 grep/glob 是教学版纯 JS 引擎。作为「契约稳定、引擎可换」的实证练习，试着把它换成
ripgrep，并观察**替换的封闭性**：你只会动 `code-search/index.ts` 里 `run` 函数（及 `walkFiles`）
的内部实现，**工具契约（`input_schema` 与 `文件:行号:命中行` 格式）、内核四文件、
其余扩展、system prompt 全部零改动，模型完全无感**。

几条落地路线，各有代价：

- **(A) `child_process` 调用系统已装的 `rg`**：最简单，但隐性依赖用户预装了 ripgrep、跨平台
  不可靠（很多机器没装）；
- **(B) npm 二进制包（如 `@vscode/ripgrep`）**：稳定，但会**触及 D21「MCP 是唯一运行时依赖」
  的叙事**、且分发变重（要下载对应平台的原生二进制）；
- **(C) 纯 JS 高性能库（如 `fast-glob`）**：折中，仍是 npm 依赖但无原生二进制。

**核心教学点**：ripgrep 是 Rust 原生二进制，真正的替换成本在**「跨平台二进制分发」这个
工程问题**，而不在搜索算法本身（搜索逻辑其实很简单）。这也正是本章坚持纯 JS 教学版、把
「要不要上真引擎」留给你按项目实际需要去权衡的原因。

## 常见坑

### 1. `run_checks` 怎么保证能找到 `tsc`/`tsx`

`demo-project` 自己没有 `node_modules`，它的 `typecheck`（`tsc --noEmit`）、`test`
（`tsx test/cart.test.ts`）用的是**快照根**的 `tsc`/`tsx`。`verify-loop/checks.ts` 在跑校验
命令时，会显式把**快照根的 `node_modules/.bin`** 前置进子进程的 `PATH`（`SNAPSHOT_BIN`），
这样不管方向 Agent 是怎么被启动的（`npm run demo` / 直接 `tsx`），项目脚本里的本地依赖都能
被解析到——这是让端到端 demo 稳定复现的关键一步。

### 2. `demo-project` 的 `typecheck` 为什么在快照里是绿的

`demo-project` 没有自己的 `@types/node`，但 `tsc` 的模块解析会沿父目录向上找 `node_modules`，
在快照根找到 `@types/node`。所以只要 `demo-project` 位于快照目录树内（`npm run demo` 正是
如此），`typecheck` 从一开始就是绿的，红灯只出在 `test`（那个逻辑 bug）。若把 `demo-project`
整个拷到快照外的目录再跑，`@types/node` 解析不到、`typecheck` 会转红——这不是 bug，是
TypeScript 模块解析沿目录向上查找的正常行为。

### 3. 评测/演示前务必显式设置 `LLM_MODEL`

延续 ch05/ch06/ch08 记录过的教训：不要相信当前 shell 环境变量里已设置的模型名就是你想要
的那个，跑之前显式 `export LLM_MODEL=deepseek-chat`（或你要用的模型）覆盖一遍——本章
快照的真实运行记录，正是在显式指定 `deepseek-chat` 后采集的。
