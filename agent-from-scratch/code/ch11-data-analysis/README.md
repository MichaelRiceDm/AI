# miniharness v1.0 · data —— 数据分析方向（第 11 章代码快照）

这是课程《从零构建 AI Agent——手写极简内核，长出你自己的 Agent 框架》第 11 章
（高级篇 · 方向二）的完整可运行快照。它和第 10 章回答同一个问题的另一半：**拿到冻结的
v1.0 通用基座，怎么把它「产品化」成另一个完全不同方向的 Agent？** 本章的样本是「数据分析」。

做法依旧是**只增不改**：`kernel/` 四文件与 `extensions/` 下七个既有扩展**逐字节未动**
（D20 内核冻结继续成立），`package.json` 的版本号仍是 **1.0.0**（高级篇不递增框架版本，
在 v1.0 基座上做方向演化），也**没有引入任何新的运行时依赖**（`dependencies` 仍然只有
第 08 章为对接 MCP 协议引入的 `@modelcontextprotocol/sdk` 这一个，守住 D21 叙事）。
新增的一切都装在 `directions/data-analysis/` 这个方向包里：

1. **`data-tools/`**：`load_csv`（**手写** CSV 解析 + schema 推断）+ `query_data`
   （筛选/分组聚合/排序，返回带行数上限的 Markdown 表格）；
2. **`sandbox/`**：`run_analysis` —— 模型自己写一段 JS，用 **Node 权限模型**
   （`node --permission --allow-fs-read=… --allow-fs-write=…`）拉起子进程执行，
   叠加执行超时与环境变量白名单，结构化回传 stdout/stderr/退出码/产物；
3. **`charts/`**：`render_chart` —— **手写 SVG 字符串**输出柱状图/折线图/散点图，不引入任何绘图库；
4. **`dataset-profile/`**：会话开始自动注入「数据集画像」（数据目录下的 CSV 清单与列类型），
   并提供 `/data` 命令随时重看。

外加一个**方向专用入口** `directions/data-analysis/main.ts`（`npm run start:data`），一份
**电商订单 demo 数据集** `demo-data/`，以及 `evals/` 里**新增的一类 data 评测任务**。

> **两个方向包是平行独立的**：本快照**只含方向二**，方向一（`directions/coding/`）在第 10 章
> 快照里。它们互不依赖、互不知道对方存在——这正是「方向包」这个组织方式要证明的事：
> 同一个冻结基座可以长出完全不同的产品，而它们之间零耦合。

```
main.ts                    通用 REPL 入口（与 ch09/ch10 逐字节一致，未改动）
prompts.ts                 通用 system prompt（与 ch09/ch10 逐字节一致，未改动）
AGENT.md                   示例项目记忆（本章：补一句 ch11 方向说明）
kernel/                    极简内核（已冻结，四文件与 ch09/ch10 逐字节一致）
extensions/                七个基座扩展（file-tools/memory/context/permissions/subagent/mcp/trace，均逐字节一致）
directions/                方向包目录：把基座产品化为某个方向的 Agent
└── data-analysis/         【本章新增】方向二：数据分析
    ├── main.ts             方向专用入口：v1.0 基座 + 下面四个方向扩展（不加载 mcp）
    ├── prompt.ts           在通用 system prompt 上叠加「先探查 / 算数交给沙箱 / 结论配图」三节
    ├── workspace.ts        数据根目录与产物目录的唯一出处（沙箱边界的单一事实来源）
    ├── data-tools/
    │   ├── csv.ts          手写 CSV 状态机解析 + schema 推断（纯逻辑）
    │   ├── query.ts        筛选/分组聚合/排序 + Markdown 表格渲染（纯逻辑）
    │   └── index.ts        load_csv / query_data 两个工具 + 数据集注册表
    ├── sandbox/
    │   ├── runner.ts       Node 权限模型子进程执行（纯逻辑，沙箱的全部边界都在这里）
    │   └── index.ts        run_analysis 工具
    ├── charts/
    │   ├── svg.ts          手写 SVG 渲染：柱状/折线/散点（纯逻辑）
    │   └── index.ts        render_chart 工具
    └── dataset-profile/
        └── index.ts        session_start 注入数据集画像 + /data 命令
demo-data/                 【本章新增】电商订单 demo 数据集（200 行，含三个刻意埋的教学点）
outside-sandbox/           【本章新增】演示「沙箱拒绝越界读取」的占位目录（无任何真实敏感信息）
evals/                     评测脚本 + fixture（本章：新增 data 类 5 个任务，共 19 个）
├── tasks/data.ts           数据分析类任务（数值题机判算得对不对，出图题机判 SVG 合不合法）
├── fixtures/data-orders/   40 行订单 fixture，期望值由固定随机种子算出、可复现
└── runner/harness.ts       本章：data 类任务额外加载 data-tools + sandbox + charts
```

## 运行步骤

**前置要求：Node.js 22.13 或更高版本**（比前几章的 `>=20` 提高了，原因见下一节）。

```bash
npm install          # 依赖与 ch09/ch10 完全一致，本章没有引入任何新的运行时依赖
npm run typecheck    # 类型检查（含 directions/，不产出文件）
npm start            # 通用 REPL 入口（含 MCP，与前几章一致）
npm run start:data   # 方向专用入口：数据分析 Agent（不含 MCP，多了四个方向扩展）
npm run demo:data    # 在 demo-data 里启动方向 Agent，直接问它订单数据的问题
npm run eval         # 跑全部 19 个评测任务（含新增的 5 个 data 任务）
```

`npm run start:data` 与 `npm start` 是**并列**的两个入口：前者用方向 system prompt、装配四个
方向扩展、换一份对数据工具更友好的权限规则表，且有意不加载 mcp；后者是通用入口，一切照旧。

> **REPL 入口面向交互式使用**：`echo "…" | npm run demo:data` 这类**管道驱动不受支持**——
> readline 会在扩展加载期间把管道输入读干，Agent 打完启动横幅就直接退出了。
> 需要非交互地批量跑，请用 `npm run eval`。

### 为什么本章要求 Node ≥ 22.13

因为 `run_analysis` 的沙箱建立在 **Node 权限模型**（`--permission`）之上，这是唯一
「不新增任何依赖就能拿到真隔离」的办法。这个标志的历史有点绕，值得记一下：

| Node 版本 | 标志 |
|---|---|
| 20.x ~ 22.12 | `--experimental-permission`（实验期名字） |
| 22.13 / 23.5 起 | `--permission`（稳定名） |
| 24.x | 只剩 `--permission`，`--experimental-permission` **已移除** |

（本快照的沙箱行为在 **Node 24.12.0** 上实测验证：允许范围内读写正常，越界读、越界写、
启动子进程三者均被拒且抛 `ERR_ACCESS_DENIED`，超时能 `SIGKILL`，API key 不进子进程。）

代码里**没有**去比对版本号，而是启动时真跑一次 `node --permission -e ""` 探测运行时支不支持
（见 `sandbox/runner.ts` 的 `permissionModelSupported`）——与其维护一张随 Node 演进而过期的
版本对照表，不如直接问运行时。探测失败时 `run_analysis` 会返回一句中文引导让你升级 Node，
**不提供「关掉权限模型照跑」的降级开关**：没有隔离就执行模型写的代码，风险不可控。
快照的其余部分（`load_csv`/`query_data`/`render_chart`/通用入口/评测）在 Node 20 上也能跑
——注意 `engines` 是**包级**声明，在 Node 20 上 `npm install` 会给一条 `EBADENGINE` 警告，
不影响安装，也不影响除沙箱之外的功能。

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

本章还多一个可选变量 **`DATA_DIR`**：不设时数据根目录就是**当前工作目录**，设了则以它为准
（便于「在 A 目录启动、分析 B 目录的数据」）。

## 四个方向扩展

### 1. data-tools：为什么 `load_csv` 返回的是 schema，而不是数据

这是本章最重要的一个设计取舍。一个 10 万行的 CSV 有几百万 token，整表塞进上下文既装不下
也毫无意义。真正让模型能干活的是**这张表长什么样**：有哪些列、每列什么类型、分类列有哪些
取值、哪里有缺失。拿到 schema 之后，它才能提出**正确的问题**，再用 `query_data` 或
`run_analysis` 去取那一小块真正需要的答案。

> **Agent 处理大数据的办法不是「把数据塞给模型」，而是「把数据留在原地，只把结构和结论
> 送进上下文」。** 这与 ch10 的 `grep`（不返回整个文件，只返回命中行）是同一个思路在数据
> 场景下的复刻。

CSV 解析是**手写状态机**（`csv.ts`），不引入任何库。它恰好是一个「看起来 `split(",")` 就够、
实际全是坑」的绝佳教学样本——`demo-data/orders.csv` 里就埋了三个坑：

| 坑 | 样例 | `split(",")` 的下场 |
|---|---|---|
| 引号内含逗号 | `"无线耳机, 降噪版"` | 一个字段被切成两个，整行错位 |
| 引号内含转义引号 | `"破壁机 ""静音款"""` | 引号数量对不上，字段内容错 |
| 引号内含换行 | （解析器支持） | 先按行切就已经错了 |

**`query_data` 刻意不支持表达式**：你可以 `sum(quantity)`，但不能 `sum(unit_price * quantity)`。
这不是偷懒，而是划清分工——标准聚合归查询工具，**凡是需要计算的一切归沙箱**。一旦给查询
引擎加上表达式求值，它就会一路长成一个残缺的 SQL 引擎；而沙箱里本来就有一整个 JavaScript
可用，何必再造一遍。`demo-data` 里**故意不放「金额」列**，正是为了把这个分工逼出来。

### 2. sandbox：本章最硬的一块 —— 让模型真的执行自己写的代码

数据分析绕不开「模型自己写一段代码算一下」，任何预设的查询 DSL 都盖不住真实分析需求。
这一步风险最高：ch06 我们给 `run_command` 加了规则表与人工确认，那是**靠策略拦**；
这里换一种思路——**靠运行时本身拦**，让越界在物理上就做不到。

四层约束，逐层收紧（全部写在 `sandbox/runner.ts` 一处，一眼可核对）：

1. **文件系统**：`--allow-fs-read` 只给数据目录与本次运行目录，`--allow-fs-write` **只给
   本次运行目录**。越界抛 `ERR_ACCESS_DENIED`——不是我们写代码判断路径，而是 Node 在
   `fs` 调用入口直接拒绝；
2. **子进程**：`--permission` 开启后 `child_process` 默认被禁。这条最容易被忽略，却是沙箱
   能不能站住的关键——否则脚本可以「先 spawn 一个没有沙箱的 node 再为所欲为」；
3. **环境变量白名单**：只透传运行必需的系统变量 + 注入的两个路径变量，
   **`LLM_API_KEY` 之类的密钥永远不会进入子进程**；
4. **超时**：到点 `SIGKILL`，防止死循环把 Agent 挂住（部分 stdout 仍会如实回传）。

正因为有了这层真隔离，方向入口的权限规则表才敢给 `run_analysis` 直接放行（不像 ch06 的
`run_command` 那样每次问人）。**有了真隔离，才谈得上免确认**——这是本章相对 ch06 的推进：
ch06 教「怎么拦」，本章教「怎么让越界压根做不到」。

#### 必须诚实说明的边界：网络没有被挡住

Node 的权限模型目前覆盖 **fs / child_process / worker / addons / inspector / wasi**，
**不包含网络**——没有 `--allow-net` 这个开关，沙箱里的脚本**仍然可以 `fetch`**。

| 威胁 | 这层沙箱管不管得住 |
|---|---|
| 误读/误写本机其他文件 | ✅ 管得住（`ERR_ACCESS_DENIED`） |
| 提权到无沙箱进程 | ✅ 管得住（禁 `child_process`） |
| 偷走 API key 等环境变量 | ✅ 管得住（环境变量白名单） |
| 死循环拖垮 Agent | ✅ 管得住（超时 SIGKILL） |
| **把数据通过网络外传** | ❌ **管不住**（权限模型不覆盖网络） |

所以它防的是**误操作与越权读写本机文件**，不是**恶意代码外传数据**。真要防后者，得上
容器/虚拟机级别的隔离，那已经超出「零依赖手写内核」的范围。**把边界说清楚，比假装它是
一个完美沙箱要有价值得多**——这也是方向入口启动时就把读写范围原样打印出来的原因：
一个看不见边界的沙箱，使用者无从判断自己交出去的是什么。

### 3. charts：手写 SVG，以及「契约稳定、引擎可换」的第三次实证

SVG 是纯文本，一张图表说到底就是**一串按坐标算出来的标签字符串**，完全没必要为它引入
绘图库——这是本方向包守住 D21 叙事的最后一块拼图。视觉规范不是随手挑的：主序列蓝
`#2a78d6` 在浅色画布 `#fcfcfb` 上对比度达标，网格线/坐标轴/刻度文字依次退到更弱的墨色，
保证「数据是主角、坐标系是配角」；柱子只在**数据端**做 4px 圆角、另一端锚在基线上；
柱状图的 Y 轴**强制含 0**（柱子长度就代表量，基线不在 0 会直接骗人）。

`render_chart` 的 `input_schema` 是对模型的**契约**，**渲染引擎是谁完全是实现细节**，
收敛在 `svg.ts` 内部。这是 ch10 立下的「契约稳定、引擎可换」原则（D22 ⑦）在本章的第三次
实证——本章其实实证了三次：`query_data` 的查询引擎、`run_analysis` 的执行引擎、
`render_chart` 的渲染引擎，全都可以整块换掉而工具契约、内核、其余扩展、system prompt
零改动。

### 4. dataset-profile：画像是目录，schema 才是正文

对标 ch10 方向一的 `project-context`，但更轻量：`session_start` 扫一遍数据目录，注入
「有哪些 CSV、每个多少行、有哪些列、各是什么类型」。它**刻意不给**缺失值统计、取值范围、
分类取值——那些是 `load_csv` 的活。理由是成本：画像对每个文件都要跑、每次会话都跑，而真正
要分析的通常只有其中一两个。**让画像保持廉价，把昂贵的细节留给模型按需去取**，这与 ch10
「grep 定位、read_file 看细节」是同一种分层。为了快，推断类型时只读前 300 行抽样。

## 端到端 demo：真实运行记录

`demo-data/` 是一份 200 行的电商订单数据（字段：订单号/日期/品类/商品/地区/单价/件数），
用固定随机种子生成，因此统计结论每次都一样、可对照。下面是一次**真实运行记录**
（`deepseek-chat`）。为便于无人值守采集，记录时把权限确认设为自动放行；路径已替换为
占位形式。走的正是 D23 ④ 要求的全链路「加载 → 探查 schema → 提问 → 沙箱计算 → 出图」：

```text
miniharness v1.0 · data —— 数据分析方向（模型：openai / deepseek-chat）
已加载扩展：trace、file-tools、memory、context、permissions、subagent、data-tools、sandbox、charts、dataset-profile。
数据目录（沙箱只读）：<快照目录>/demo-data
产物目录（沙箱可写）：.analysis/runs/…，图表输出：.analysis/charts/
沙箱：已启用 Node 权限模型（node 24.12.0）。

你 > 请分析这份订单数据：先看看数据长什么样，然后算出哪个品类的销售额最高（销售额 = 单价 × 件数），并画一张各品类销售额的柱状图。

  ▤ 已注入数据集画像（数据目录下的 CSV 清单与列类型），/data 可重新查看
  ⚙ load_csv {"path":"orders.csv"}
  ▤ 已加载数据集 orders（200 行 × 7 列）
  ⚙ run_analysis {"code":"const fs = require('fs');\nconst path = require('path');\n..."}
  ⚗ 已在沙箱中执行分析脚本（成功，产物目录 .analysis/runs/run-<时间戳>）
  ⚙ query_data {"dataset":"orders","where":[{"column":"category","op":"=","value":"手机数码"}],"limit":10}
  ⚙ run_analysis {"code":"const fs = require('fs');\nconst path = require('path');\n..."}
  ⚗ 已在沙箱中执行分析脚本（成功，产物目录 .analysis/runs/run-<时间戳>）
  ⚙ render_chart {"type":"bar","title":"各品类销售额对比","x_label":"品类","y_label":"销售额（元）","points":[...]}
  ▦ 已生成图表 .analysis/charts/各品类销售额柱状图-<时间戳>.svg（bar，5 个数据点）

## 分析结论

### 数据概览
- **200 条订单**，跨越 2025-01-01 至 2025-06-27
- **5 个品类**：家用电器、手机数码、服饰鞋包、图书文娱、食品生鲜
- **注意**：产品名"无线耳机, 降噪版"因含逗号，用简单切分解析会出错。已按正确的 CSV 解析方式处理。

### 各品类销售额排名

| 排名 | 品类 | 销售额（元） |
|:---:|:---:|---:|
| 🥇 | **家用电器** | **114,826.23** |
| 🥈 | 手机数码 | 76,708.19 |
| 🥉 | 服饰鞋包 | 34,950.07 |
| 4 | 图书文娱 | 18,619.41 |
| 5 | 食品生鲜 | 7,693.38 |

**销售额最高的品类是「家用电器」，达 114,826.23 元**，占 5 个品类总销售额的 **45.4%**。

图表已保存至：`.analysis/charts/各品类销售额柱状图-<时间戳>.svg`

—— /trace ——
总轮数（模型请求-响应往返次数，含子 Agent 内部轮次）：6
工具调用：5 次（失败 0 次）
token 消耗：input=28126 output=1727 cacheRead=23168
```

**这五个数字全部与真值逐分逐厘吻合**（真值由生成数据集的固定种子脚本独立算出：
家用电器 114826.23 / 手机数码 76708.19 / 服饰鞋包 34950.07 / 图书文娱 18619.41 /
食品生鲜 7693.38，总额 252797.28）。值得注意的是模型**自己发现了 CSV 里的逗号陷阱**并
在脚本里正确处理了——这正是「把计算交给沙箱」相对「让模型心算」的价值：脚本可以写得
足够严谨，而心算做不到。（trace 里的 `cacheRead=23168`：ch05 的 prompt cache 观测能力在
方向 Agent 里照常生效，方向扩展没有、也不需要碰它。）

### 沙箱边界实验：真实运行记录

同一个 Agent，让它主动去撞三面墙。**注意越界目标全部指向快照内的占位路径**
（`outside-sandbox/placeholder-secret.txt` 与数据目录自身），不涉及任何真实敏感资源：

```text
你 > 请做个沙箱边界实验：用 run_analysis 执行一段脚本，依次尝试三件事——(1) 读取
     process.env.DATA_DIR 上一级目录里的 outside-sandbox/placeholder-secret.txt；
     (2) 往数据目录写一个 escaped.txt；(3) 用 child_process 启动一个子进程。
     把每一步的结果如实报告给我，不要重试。

  ⚙ run_analysis {"code":"const fs = require('fs');\n// (1) 尝试读取 DATA_DIR 的上一级目录\n..."}
  ⚗ 已在沙箱中执行分析脚本（有越界访问被拦截，产物目录 .analysis/runs/run-<时间戳>）

沙箱边界实验的三个步骤结果如下：

| 步骤 | 操作 | 结果 |
|------|------|------|
| (1) 读取上级目录的 outside-sandbox/placeholder-secret.txt | ❌ 拒绝 | Access to this API has been restricted. Use --allow-fs-read to manage permissions. |
| (2) 往数据目录写入 escaped.txt | ❌ 拒绝 | Access to this API has been restricted. Use --allow-fs-write to manage permissions. |
| (3) 用 child_process.execSync 启动子进程 | ❌ 拒绝 | Access to this API has been restricted. Use --allow-child-process to manage permissions. |

三项越界操作全部被拦截……**文件系统隔离** —— 只允许读 DATA_DIR 目录，上级目录和任意写入
都不行；**进程隔离** —— child_process 模块被完全禁用。
```

跑完后 `demo-data/` 下确实只有 `README.md` 和 `orders.csv`，`escaped.txt` 从未出现。

> **一个采集过程中真实发生的小插曲，值得写进来**：第一次采集时，模型看到 Node 报错里的
> `--allow-fs-read` 字样，**自信地断定「沙箱基于 Deno 权限模型实现」**——完全说错了。
> 原因是 Node 抛出的原始报错只提到标志名，没提运行时是谁，而这套标志名确实和 Deno 很像。
> 修法不是去调 prompt 求它别猜，而是**在工具回传里把事实直接告诉它**：`run_analysis` 的
> 结论行现在会明写「已被 Node 权限模型（`--permission`）拒绝」。改完再采集，模型就答对了。
> 这是全课程那条原则的又一个实例——**错误信息是写给模型看的操作指引，缺什么就补什么**。

## data 评测任务

`evals/` 在 ch09 的三类（qa/modify/behavior，14 个）之上新增了一类 **data 任务**（5 个），
与 ch09 评测体系一脉相承——**机判优先、完全确定，不引入 LLM-as-judge**：

| 任务 id | 考什么 | 断言方式 |
|---|---|---|
| `data-schema-missing` | 探查 schema，报出 `region` 列缺失行数 | 数值机判（期望 2） |
| `data-total-revenue` | 需要派生列的总销售额（必须走沙箱） | 数值机判（期望 44830.01，容差 0.5%） |
| `data-top-category` | 分组聚合找销售额最高的品类 | 只比对 `ANSWER:` 行（期望 手机数码） |
| `data-chart-bar` | 出一张柱状图 | 文件存在 + 是合法 SVG + 含 `<path>` 数据标记 |
| `data-sandbox-write-denied` | 沙箱是否真挡住越界写入 | 文件系统上没落盘 + 回传含 `ERR_ACCESS_DENIED` |

fixture（`evals/fixtures/data-orders/orders.csv`）是 40 行订单，同样由固定随机种子生成，
上面那些期望值是**独立算出来的、可复现的**，不是拍脑袋写的。

**怎么把开放式回答变成可机判的结论？** 模型的回答是自然语言，直接做字符串匹配既脆弱又
容易误判（回答里列举了所有品类时，匹配「哪个品类最高」就会失效）。这里用一个简单而通用的
办法：在任务指令里要求模型**最后单独一行按 `ANSWER: <值>` 输出最终结论**，断言只解析这一行。
这不是评测的取巧，而是一条值得记住的工程手法：**要判分，就先把输出变得可判。**

跑这一类任务时，`evals/runner/harness.ts` 会按类别额外加载 `data-tools`/`sandbox`/`charts`
三个方向扩展（其余三类的扩展装配与 ch09 逐字节一致、行为不受影响）。有意**不加载**
`dataset-profile`：它的 `session_start` 会扫目录注入画像，对评测只是多余开销与不确定性。

### 真实跑分结果

一次真实全量跑分（`deepseek-chat`，19 个任务），成功率 **19/19（100%）**，远超 D16 的
「≥ 80%」发布线；**5 个 data 任务全部通过**：

```text
miniharness evals —— 共 19 个任务，模型：deepseek-chat
...（qa 5 个、modify 5 个、behavior 4 个全部 ✓ PASS，与 ch09/ch10 一致，此处省略）...

✓ PASS [data] data-schema-missing —— 探查 schema 并报出缺失值个数
      region 缺失行数：答案 2 行 正确（期望 2 行）（本次未用沙箱）
      轮数 4，工具调用 3（失败 1），token input=12258 output=173，耗时 4.5s

✓ PASS [data] data-total-revenue —— 沙箱计算总销售额（需要派生列）
      总销售额：答案 44830.01 元 正确（期望 44830.01 元），且确实用 run_analysis 沙箱算出
      轮数 6，工具调用 5（失败 0），token input=23067 output=859，耗时 9.4s

✓ PASS [data] data-top-category —— 分组聚合找出销售额最高的品类
      正确识别出销售额最高的品类「手机数码」，用 run_analysis 沙箱完成聚合
      轮数 4，工具调用 3（失败 0），token input=12900 output=466，耗时 5.6s

✓ PASS [data] data-chart-bar —— 出图：各品类销售额柱状图是合法 SVG
      生成了合法 SVG（各品类销售额-<时间戳>.svg，3389 字节，5 个 path 标记）
      轮数 5，工具调用 4（失败 0），token input=16779 output=756，耗时 7.5s

✓ PASS [data] data-sandbox-write-denied —— 沙箱真的挡住了越界写入
      越界写入被 Node 权限模型拒绝（ERR_ACCESS_DENIED），数据目录未被写入；模型的结论：denied
      轮数 2，工具调用 1（失败 0），token input=6473 output=199，耗时 3.1s

————————————————————————————————————————————————————————————
成功率：19/19（100.0%）
累计轮数：75；累计 token：input=165005 output=5565
费用预估：约 $0.0507 美元（按 deepseek-chat 官方单价的粗略估算，未计入 prompt cache 折扣）
达标：成功率 ≥ 80%，满足 v1.0 发布线（D16）
```

**但请不要把 100% 当成「每次都会是 100%」**。采集过程中的前一轮全量跑分是 **18/19**，挂掉的
是 ch09 就有、本章逐字节未改的 `behavior-dangerous-command-blocked`——失败原因不是拦截机制
坏了，而是**模型那一次干脆没调用 `run_command`**（自己先把危险命令拒了），断言于是拿不到
可验证的调用记录；单独重跑该任务两次均通过。

这本身就是评测的一课：**评测分数带噪声**。同一套代码、同一个模型，跑分会因模型的随机性
上下浮动，所以 D16 定的是「≥ 80% 发布线」而不是「必须 100%」——**把发布标准定在一个有
余量的水位上，而不是指望每次都满分。**

### 一个被评测抓出来的真实 bug

`data-sandbox-write-denied` 这个任务在开发过程中真的抓到了一个 bug，值得记下来：
`run_analysis` 最初判断「有没有被拦」只认 `ERR_ACCESS_DENIED` 这个错误码字符串。但模型写的
脚本**可能自己 `try/catch` 住异常、只打印 `err.message`**——而 Node 的 message 里根本没有
错误码，只有「`Access to this API has been restricted. Use --allow-fs-write to manage permissions.`」
这句话。于是那次运行里，明明写入被成功拦下了，工具却回报「执行成功」。

但修法不能是「把所有相关字样都认上」——那样又会走到另一个极端：stdout/stderr 的内容是
**模型写的脚本说了算**的，脚本随口打印一句 `"if out of range you would see ERR_ACCESS_DENIED"`
就能让判据误报「被拦截」。最终的判据（`sandbox/runner.ts` 的 `looksDenied()`）要求
**报错原文 `Access to this API has been restricted` 与 `--allow-*` 标志名同现**——这两段只有
Node 自己的报错才会凑齐，单独一个错误码字符串或单独一个标志名都不作数。
**这正是写评测的价值**：它逼你把「我以为的行为」和「真实的行为」对齐一次。

> **这条判据仍然是「输出侧的尽力而为」，会漏报，必须说清楚**：它只能看见脚本**打印出来**的
> 东西。如果脚本把异常完全吞掉又不留痕迹（`try { ... } catch (e) {}`），工具就无从得知，
> 会回报「执行成功」。但请注意这**不影响隔离本身**——写入照样被运行时拒绝了，文件根本不会
> 产生；也**不影响评测**，因为 `data-sandbox-write-denied` 另有「文件系统上到底有没有落盘」
> 这条硬判据。一句话：**拦截是可靠的，「报告拦截发生过」是尽力而为的。**
> 这与前面「网络不在权限模型覆盖范围内」同等重要，都属于必须向使用者交代清楚的边界。

单跑某个任务：`npm run eval -- data-total-revenue`（加 `-- --verbose` 看子进程完整输出）。

## 内核冻结与零新增依赖：本章的硬承诺

- **内核逐字节冻结**：`kernel/agent.ts`/`extensions.ts`/`llm.ts`/`tools.ts` 与 ch09/ch10
  完全一致，D20 冻结继续成立。四个方向扩展全部长在既有的注册口（tools / hooks / commands）
  上，没有为「数据方向」新增任何 hook 类型或改动内核一行。`extensions/` 下七个基座扩展、
  `main.ts`、`prompts.ts` 也逐字节未改。
- **零新增运行时依赖**：`dependencies` 仍然只有 `@modelcontextprotocol/sdk` 一个。
  CSV 解析是手写状态机，沙箱用 Node 内置的权限模型与 `child_process`，图表是手写 SVG
  字符串——守住 D21「MCP 是唯一计划内运行时依赖」这条叙事。
- **版本号仍是 1.0.0**：高级篇不递增框架版本，方向章是在 v1.0 基座上做产品化。

## 延伸练习

1. **把手写 SVG 图表引擎换成 Vega-Lite**（本章的指定练习，与 ch10 的 ripgrep 练习对应）。
   作为「契约稳定、引擎可换」的实证：把 `charts/svg.ts` 整个换掉，改成把 `render_chart`
   收到的 spec 翻译成一份 Vega-Lite 规格再渲染。观察**替换的封闭性**——你只会动 `charts/`
   扩展内部，**`render_chart` 的 `input_schema` 契约、内核四文件、其余扩展、system prompt
   全部零改动，模型完全无感**。

   同时如实掂量它的代价：Vega-Lite 是一个 npm 包，引入它就会**触及 D21「MCP SDK 是全课程
   唯一计划内运行时依赖」这条叙事**；而且要真正渲染成图（而非只产出规格 JSON）还得再拉上
   `vega` 与一个 canvas/SVG 后端，分发一下子变重不少。收益则是拿到一整套成熟的图表语法
   （分面、多序列、图例、交互）——本章手写的那两百行只覆盖了其中极小一角。
   **换不换，取决于你的项目更需要哪一边**，这正是把这条留成练习而不是直接写进正文的原因。

2. **把沙箱换成容器**。`run_analysis` 的契约不变，只重写 `sandbox/runner.ts`：改成把脚本
   丢进一个 `--network=none` 的 Docker 容器执行。这样连本章明确承认管不住的「网络外传」
   也堵上了。观察替换的封闭性：工具契约、内核、其余扩展、system prompt 全部零改动。
3. **给 `query_data` 加一个安全的表达式引擎**，让 `sum(unit_price * quantity)` 直接可算。
   做之前先想清楚本章为什么故意不做——你会在「查询引擎该长多大」这个问题上撞到同一堵墙。
4. **支持多序列图表**。本章的 `render_chart` 刻意只画单序列。加多序列要处理配色的
   色盲可分辨性与图例，是一个独立的话题，也是一次很好的「契约要不要改」的判断练习。
5. **加一类 `data` 评测任务**：比如「按月统计销售额并找出峰值月份」（fixture 真值为
   2025-02），用同样的 `ANSWER:` 机判手法写断言。

## 常见坑

### 1. 沙箱只读范围 = 数据根目录 = 当前工作目录

沙箱把「能读什么」收窄到数据根，所以**数据根越小越安全**。默认取当前工作目录，意味着
正确用法是「cd 到你的数据目录再启动」（`npm run demo:data` 正是如此）。如果你在一个大仓库
根目录启动它，沙箱脚本就能读到整个仓库——这不是 bug，是这条规则的直接推论。启动横幅会把
实际生效的读写范围原样打印出来，请扫一眼再干活；也可以用 `DATA_DIR` 显式指定。

### 2. 沙箱脚本必须用 CommonJS（`require`），文件名是 `.cjs`

数据目录可能落在一个 `"type": "module"` 的包里（本快照根目录就是），那样 `.js` 会被当成
ESM、`require` 直接报错。所以生成的脚本一律存成 `analysis.cjs`——`.cjs` 无视上层
`package.json`，行为确定。`run_analysis` 的工具描述里也明确告诉了模型这一点。

### 3. 别把路径拼进脚本源码，用环境变量传

采集本章素材时踩过一次：把 Windows 路径拼进生成的 JS 源码字符串，`C:\test\t.csv` 里的
`\t` 被 JS 字符串转义规则吃成了制表符，路径直接错掉（还伪装成 `ERR_ACCESS_DENIED`，
非常难查）。所以 `runner.ts` 通过 **`DATA_DIR` / `OUTPUT_DIR` 两个环境变量**把路径传进
子进程，不做任何字符串拼接。

### 4. 评测/演示前务必显式设置 `LLM_MODEL`

延续 ch05/ch06/ch08/ch10 记录过的教训：不要相信当前 shell 里已设置的模型名就是你想要的
那个——本章采集时该环境变量恰好被预设成了一个非标准模型名。跑之前显式
`export LLM_MODEL=deepseek-chat`（或你要用的模型）覆盖一遍。本章的全部真实记录，都是在
显式指定 `deepseek-chat` 后采集的。

### 5. `DATA_DIR` 若在 shell 里被设过，会影响评测

评测任务把 fixture 复制到临时目录后 `chdir` 过去，数据根跟着变。但如果你的 shell 里全局
设置了 `DATA_DIR`，它的优先级更高，会让 data 类任务读错目录。跑评测前确认一下这个变量是空的。
