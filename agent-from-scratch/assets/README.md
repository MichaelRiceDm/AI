# 组件登记册（chapter-author 唯一组件参考）

> 维护者：site-engineer。本文档登记教程站全部公共组件的 HTML 用法与约定。
> 章节作者**只允许**使用本文档登记的组件与 class；需要新组件时向主编提出，由 site-engineer 实现并登记。
> 硬性约束：零 CDN、零外部资源；所有页面双击（file://）即可工作。

## 目录

1. [页面骨架约定](#1-页面骨架约定)
2. [代码块 .code-block](#2-代码块-code-block)
3. [静态终端 .terminal](#3-静态终端-terminal)
4. [Callout 提示框](#4-callout-提示框)
5. [练习折叠 .exercise / .answer](#5-练习折叠-exercise--answer)
6. [通用折叠 .collapse](#6-通用折叠-collapse)
7. [章末 Quiz](#7-章末-quiz)
8. [验收清单 .checklist](#8-验收清单-checklist)
9. [上一章 / 下一章导航](#9-上一章--下一章导航)
10. [页内 TOC（自动生成）](#10-页内-toc自动生成)
11. [表格 .table-wrap](#11-表格-table-wrap)
12. [徽标 / 按钮 / 进度条](#12-徽标--按钮--进度条)
13. [内联 SVG 图示配色钩子](#13-内联-svg-图示配色钩子)
14. [章节页头部 .chapter-header](#14-章节页头部-chapter-header)
15. [localStorage 键与发布流程](#15-localstorage-键与发布流程)
16. [AI 助教（assistant.js，D19）](#16-ai-助教assistantjsd19)
17. [静态资源页组件（四页专用）](#17-静态资源页组件四页专用)

---

## 1. 页面骨架约定

新章节从 `chapters/_template.html` 复制起步。骨架关键点：

```html
<body data-root="../" data-chapter="ch02-agent-loop" class="has-toc">
  <a class="skip-link" href="#main">跳到正文</a>
  <header class="topbar">…（模板已含，勿改结构）…</header>
  <nav class="sidebar" data-sidebar aria-label="章节导航"></nav>
  <div class="backdrop"></div>
  <main class="layout">
    <div class="content" id="main">
      <article class="content-inner">
        …正文…
        <nav class="chapter-nav" data-chapter-nav></nav>
      </article>
    </div>
  </main>
  <aside class="page-toc" data-page-toc aria-label="本页目录"></aside>
  <script src="../assets/js/main.js"></script>
</body>
```

- `data-root`：相对站点根的前缀。章节页为 `"../"`，首页与四个顶层静态页为 `"./"`。**JS 全部相对链接依赖它，写错会 404**。
- `data-chapter`：本章 slug（与文件名一致，不含 `.html`）。侧边栏高亮、上一/下一章、访问记录、验收清单持久化全靠它。
- `data-page`：**仅四个顶层静态页使用**（`glossary` / `faq` / `reading-map` / `showcase`），值与文件名一致。用于侧边栏「参考资料」分组的高亮与四页互链时排除自己。章节页**不写**这个属性——写了会被当成非章节页，丢掉进度记录与上一/下一章。
- `class="has-toc"`：正文区为右侧 TOC 让出空间；首页等无 TOC 页面不加。
- `<script>` 必须放在 `</body>` 前（非 head），且用相对路径。
- 侧边栏、页内 TOC、上一/下一章导航均为**空容器**，内容由 JS 从章节配置生成，**不要手写**。

## 2. 代码块 .code-block

```html
<figure class="code-block" data-lang="ts" data-add="3-5,9" data-collapse="20">
  <figcaption class="code-head">
    <span class="code-file">kernel/agent.ts</span>
    <span class="code-lang">ts</span>
  </figcaption>
  <pre><code>export async function runAgent(input: string) {
  // …源码原样粘贴，无需转义高亮，但 & < > 需转义为 &amp; &lt; &gt;
}</code></pre>
</figure>
```

- `data-lang` **支持清单**（高亮器为内置轻量实现，只认以下值）：
  | 值 | 别名 | 说明 |
  |---|---|---|
  | `ts` | `js` | TS/JS 同一套规则 |
  | `json` | — | |
  | `bash` | `sh`、`shell` | 注释、字符串、`$VAR`、常用命令、`-flag` |
  | `powershell` | `ps1`、`pwsh` | 注释 `#` 与 `<# #>`、单双引号字符串与 here-string、`$变量`（含 `$env:` 与 `$true/$false/$null`）、`Verb-Noun` cmdlet、`-参数` 与 `-eq`/`-and` 等运算符、数字 |
  | `text` | — | **显式纯文本**：只做 HTML 转义、零着色。目录树、原样输出等请标 `text` |
  - **未知语言自动降级为纯转义**（行为等同 `text`）：不报错、不误着色，但请不要依赖这一点——正式章节一律使用上表登记的值。
  - 省略 `data-lang` 时读 `<code class="language-ts">`；两者都没有则不高亮（同纯转义）。
- `data-add`：**diff 新增行高亮**，行号从 1 起，支持区间与逗号：`"3-5,9"`。行前自动加绿色 `+` 标记。
- `data-collapse`：**超长代码折叠**，值为默认展示行数（省略值默认 20）。仅当总行数 > 展示行数 + 5 时才折叠，出现「展开完整代码」按钮。
- 复制按钮由 JS 自动注入到 `.code-head` 右侧，**不要手写**；复制的是代码原文（不含 `+` 标记）。
- 没有文件名的代码片段可省略整个 `<figcaption>`，JS 会补一个只含语言标签的极简头部。
- 代码内 HTML 特殊字符必须转义（`&amp;` `&lt;` `&gt;`），高亮器按转义前的文本工作，无需其他处理。
- 横向滚动发生在代码块内部，不会撑破页面。

## 3. 静态终端 .terminal

呈现真实运行记录（替代视频/动图，D15）：

```html
<div class="terminal">
  <div class="terminal-bar">
    <span class="dot"></span><span class="dot"></span><span class="dot"></span>
    <span class="terminal-title">bash — npx tsx agent.ts</span>
  </div>
  <pre class="terminal-body"><span class="t-prompt">$</span> <span class="t-cmd">npx tsx agent.ts "列出当前目录"</span>
<span class="t-dim">[tool_use] list_files { path: "." }</span>
agent.ts  llm.ts  tools.ts
<span class="t-ok">✔ 任务完成（2 轮，1,204 tokens）</span>
<span class="t-err">Error: ANTHROPIC_API_KEY 未设置</span></pre>
</div>
```

- 内容为静态文本，不做任何高亮处理；着色 span 由作者按语义手工标注：
  `t-prompt`（提示符）、`t-cmd`（用户命令）、`t-dim`（次要输出）、`t-ok`（成功）、`t-err`（错误）。
- 三个 `.dot` 固定写三个，颜色自动分配（红/黄/绿）。
- `<pre>` 内**顶格书写**，缩进会原样呈现。

## 4. Callout 提示框

三种语义：`callout-info`（背景知识）、`callout-tip`（实践建议）、`callout-warn`（易错警告）。

```html
<div class="callout callout-warn">
  <p class="callout-title">别把 system prompt 塞进 messages</p>
  <p>Anthropic Messages API 的 system 是顶层参数……</p>
</div>
```

- `.callout-title` 可省略；语义徽标（INFO / TIP / WARN）由 CSS 自动加在标题前。
- 内部可放段落、列表、行内代码；不建议嵌套代码块组件。

## 5. 练习折叠 .exercise / .answer

```html
<details class="exercise">
  <summary>练习 2-1：给 loop 加一个最大轮数保护</summary>
  <div class="exercise-body">
    <p>修改 <code>agent.ts</code>，当循环超过 10 轮时……</p>
    <details class="answer">
      <summary>查看参考答案</summary>
      <div class="answer-body">
        <p>思路：……</p>
      </div>
    </details>
  </div>
</details>
```

- 练习默认折叠、答案再套一层折叠（D18：答案随章内折叠交付）。
- `exercise-body` / `answer-body` 两层包裹 div 必须保留（控制内边距）。
- `.exercise` 是**练习语义**（带练习色箭头，代表「要动手做的题」）。附录、长说明等非练习内容请用 [通用折叠 .collapse](#6-通用折叠-collapse)。

## 6. 通用折叠 .collapse

语义中性的折叠容器，用于附录、超长补充说明、可选深入阅读等**非练习**场景：

```html
<details class="collapse">
  <summary>附录：TS 速览（十分钟够用版）</summary>
  <div class="collapse-body">
    <p>…任意正文、代码块、callout、表格…</p>
  </div>
</details>
```

- 与 `.exercise` 的区别：中性外观（次级底色、灰色折叠箭头，无练习前缀/图标），语义上不代表练习题；练习一律用 `.exercise`。
- `.collapse-body` 包裹 div 必须保留（控制内边距）。
- 内部可放代码块、callout、表格等登记组件；**不要**在 `.collapse` 内再嵌 `.exercise` / `.answer`（语义混乱），`.collapse` 之间也不建议互相嵌套。
- 默认折叠；需要默认展开时在 `<details>` 上加 `open` 属性。
- 纯 CSS 组件，无 JS 行为，不参与任何持久化。

## 7. 章末 Quiz

单选判定，纯前端，不记录答题结果：

```html
<div class="quiz" data-quiz data-explain="loop 的退出条件是模型不再请求工具调用。">
  <p class="quiz-q">1. Agent loop 什么时候结束？</p>
  <ol class="quiz-options">
    <li><button type="button" class="quiz-option">A. 执行满 10 轮之后</button></li>
    <li><button type="button" class="quiz-option" data-correct>B. 模型回复中不再包含 tool_use</button></li>
    <li><button type="button" class="quiz-option">C. 工具执行报错时</button></li>
  </ol>
  <p class="quiz-feedback" hidden></p>
</div>
```

- 一题一个 `.quiz` 容器；`data-correct` 标在正确选项上（**恰好一个**）。
- `data-explain`（可选）：判定后追加在反馈文案后的解析。
- 点击任一选项即判定并锁定；正确项自动标绿。
- `<p class="quiz-feedback" hidden>` 必须保留，反馈文案由 JS 填充。

## 8. 验收清单 .checklist

勾选状态存 localStorage，按章节隔离：

```html
<ul class="checklist" data-checklist>
  <li><label><input type="checkbox"> <span>能口述 agent loop 的四个步骤</span></label></li>
  <li><label><input type="checkbox"> <span>ch02 快照在本机跑通</span></label></li>
</ul>
```

- `data-checklist` 留空即可，默认用当前页 `data-chapter` 作存储 key；一章**只放一个**清单。
- 文字必须包在 `<span>` 里（勾选后划线样式依赖它）。
- 清单条目**只增不删、只在末尾追加**：持久化按条目序号存储，中途插入/删除会错位已发布章节读者的勾选记录。确需重排时通知 site-engineer 处理迁移。

## 9. 上一章 / 下一章导航

正文末尾放一个空容器，内容由 JS 按章节配置生成（含未发布章的禁用态）：

```html
<nav class="chapter-nav" data-chapter-nav></nav>
```

## 10. 页内 TOC（自动生成）

- 右侧悬浮 TOC 由 JS 收集 `.content-inner` 内全部 `<h2>` 生成，滚动时自动高亮当前小节；`<h3>` 不进 TOC。
- 因此**八段式的每一段标题用 `<h2>`**，段内小节用 `<h3>`。
- `<h2>` 不足 2 个时 TOC 自动隐藏。h2 无 id 时 JS 自动补 `sec-N`；如需稳定锚点可手写 id。
- 窗口宽 ≤1200px 时 TOC 不显示（设计如此）。

## 11. 表格 .table-wrap

宽表格必须包一层滚动容器，否则窄屏会撑破页面：

```html
<div class="table-wrap">
  <table>…</table>
</div>
```

## 12. 徽标 / 按钮 / 进度条

```html
<span class="badge badge-published">已发布</span>
<span class="badge badge-pending">待发布</span>
<a class="btn" href="…">普通按钮</a>
<a class="btn btn-primary" href="…">主按钮</a>
<div class="progress"><div class="progress-bar" style="width: 40%"></div></div>
```

- 首页的进度条/继续学习使用 `data-progress-bar` / `data-progress-label` / `data-continue` 挂钩，由 JS 驱动，章节页不用。

## 13. 内联 SVG 图示配色钩子

图示一律内联 SVG（D1/第 8 节），**不写死颜色**，用以下 class 让图跟随深浅主题：

| class | 用途 |
|---|---|
| `diagram-box` | 普通节点框（surface 底 + border 描边） |
| `diagram-box-accent` | 强调节点框（accent 弱底 + accent 描边） |
| `diagram-text` / `diagram-text-dim` / `diagram-text-accent` | 正文 / 次要 / 强调文字 |
| `diagram-line` | 连线（配合 marker 时箭头 fill 用 `currentColor` 并在 svg 上设 `color: var(--c-text-dim)`） |

```html
<svg viewBox="0 0 560 120" role="img" aria-label="Agent = Model + Harness">
  <rect class="diagram-box-accent" x="10" y="30" width="150" height="60" rx="10"/>
  <text class="diagram-text" x="85" y="65" text-anchor="middle">Model</text>
  <line class="diagram-line" x1="160" y1="60" x2="220" y2="60"/>
</svg>
```

- `<text>` 记得设 `font-size`（SVG 内不继承页面字号习惯值）。
- 首页 hero 图示已内置，章节内架构图/时序图按此约定自绘。

## 14. 章节页头部 .chapter-header

```html
<header class="chapter-header">
  <p class="chapter-eyebrow">基础篇 · ch02 · miniharness v0.1</p>
  <h1>最小 Agent Loop</h1>
  <p class="chapter-meta">本章产出：agent.ts（agent loop）+ tools.ts（3 个基础工具）＝ miniharness v0.1（快照 code/ch02-v0.1）</p>
</header>
```

## 15. localStorage 键与发布流程

站点使用的存储键（全部 `mh:` 前缀，作者不要直接读写）：

| 键 | 内容 |
|---|---|
| `mh:theme` | `"light"` / `"dark"`（手动主题） |
| `mh:visited` | 已访问章节 slug 数组（供首页进度条） |
| `mh:last` | 最近访问章节 slug（供「继续学习」） |
| `mh:checklist:<slug>` | 该章验收清单已勾选条目序号数组（静态页显式传 key，如 `mh:checklist:showcase`） |
| `mh:assistant:provider` | AI 助教当前所选平台（`deepseek`/`zhipu`/`qwen`/`anthropic`） |
| `mh:assistant:key:<provider>` | 该平台的 API key（**仅本机**，按平台隔离，切换平台不互相覆盖） |
| `mh:assistant:model:<provider>` | 该平台的自定义模型名（留空则用平台默认模型） |

**新章节发布流程**（chapter-author 完成正文后，由 site-engineer 或主编操作）：

1. 章节文件命名为 `chapters/<slug>.html`，slug 必须与 `assets/js/main.js` 中 `COURSE` 配置一致；
2. 把 `main.js` 中该章的 `published` 改为 `true` —— 侧边栏、首页卡片、上一/下一章的可点状态即全站同步，**不需要改任何 HTML**。

**四个顶层静态页刻意不进进度体系**：`glossary` / `faq` / `reading-map` / `showcase` 不在 `COURSE` 里，只在 `RESOURCES` 里。它们不写 `mh:visited`、不改 `mh:last`、不计入首页「已学 N / 13 章」——它们是查阅工具而非学习单元，计进去会让进度条与「继续学习」失真。

其他注意：

- 页面正文外链（延伸阅读等）允许 `https://` 超链接，但**禁止**任何外部资源加载（脚本/样式/字体/图片/iframe）与 fetch 请求；
- 深浅色都必须检查：不要在正文里写内联颜色，统一用 CSS 变量与登记组件。

## 16. AI 助教（assistant.js，D19）

页面级悬浮聊天助教：学员**自带 API key**、浏览器**直连**模型端点。这是 D1「站点资源零网络」的**唯一例外**——仅在学员主动点「发送」时发起可选网络请求，加载时零网络、默认不激活、失败不影响任何学习功能。

### 挂载（章节作者/新页面只需一行）

在 `</body>` 前、`main.js` 之后追加一行脚本即可，**无需占位容器**（入口 UI 由脚本注入 `<body>`）：

```html
<script src="../assets/js/main.js"></script>
<script src="../assets/js/assistant.js"></script>   <!-- 章节页用 ../；首页用 ./ -->
```

- 样式已合并进 `assets/css/style.css`（第 17 节，class 前缀 `mh-asst-`），页面已引 `style.css` 即自动生效，**不需要再加 `<link>`**。
- 上下文自动从页面读取：章节标题取 `.chapter-header h1`（首页取 `.hero h1`），当前小节取滚动位置对应的 `.content-inner h2`，选中正文取 `window.getSelection()`——章节作者按既有骨架写作即可，无需为助教做任何额外标注。
- 已挂载页面：`_template.html`、`index.html`、`ch00-intro.html`、`ch01-model-api.html`、`ch02-agent-loop.html`、`ch03-tools-extensions.html`、`ch04-prompt-memory.html`、`ch05-context.html`、`ch06-permissions.html`、`ch07-subagent.html`、`ch08-mcp.html`、`ch09-evals.html`、`ch10-coding.html`、`ch11-data-analysis.html`，以及四个顶层静态页 `glossary.html`、`faq.html`、`reading-map.html`、`showcase.html`（这四页在站点根目录，脚本路径用 `./`）。新章节从模板复制即自带。

### 行为要点

- **入口**：右下角悬浮「问助教」按钮，点开为面板（移动端 ≤640px 变贴底全宽抽屉），可最小化 / 关闭。
- **设置区**：平台下拉（DeepSeek 默认 / 智谱 / Qwen / Anthropic）＋ key ＋ model（随平台带默认占位）。key/model 按平台隔离存 localStorage（见第 15 节），面板内显著声明「key 仅存本机、经 HTTPS 直发平台、不经过教程站」。
- **上下文注入**：发问时把「章节标题＋当前小节＋选中正文」拼进课程助教人设 system prompt；选中正文会浮现「就这段提问」药丸，点开即带引用。
- **多轮对话** + 发送中/错误态；**费用轻提示**：显示本次与本会话累计 token（若响应含 usage），不做硬限制。
- **降级**：未配 key / fetch 失败 → 友好文案 + 「复制问题去网页版」外链兜底（每平台一个官方入口）；`navigator.onLine === false` → 入口仍在，发送时提示离线不可用。

### 供 ch05「上下文工程」教学引用（活教材）

`assistant.js` 顶部导出无 DOM 依赖的纯函数到 `window.MiniAssistant` / `module.exports`，可在正文直接引用讲解「system prompt 注入上下文」：

| 导出 | 用途 |
|---|---|
| `MiniAssistant.buildSystemPrompt(ctx)` | 把 `{chapter, section, selection}` 拼进助教人设 —— context engineering 的最小实例 |
| `MiniAssistant.buildRequest(provider,key,model,sys,history)` | 按平台装配 `{url,headers,body}`（Anthropic 三头 vs OpenAI 兼容两头的差异，正是 ch01 `llm.ts` 适配层的浏览器版） |
| `MiniAssistant.normalizeResponse(provider,data)` | 两种响应格式归一化为 `{text, usage}` |
| `MiniAssistant.PROVIDERS` / `PROVIDER_ORDER` | 四平台端点/默认模型/网页版兜底入口配置表 |

- 建议锚点：在 ch05 正文放一个小节（实际落地为 `<h3>`，避免多开一个顶级 `<h2>` 破坏八段式模板固定的 8 个大节；如「案例：本站 AI 助教如何注入上下文」），代码块直接引 `buildSystemPrompt`/`buildRequest` 源码片段；给该小节手写稳定 id（如 `id="sec-assistant-case"`）便于跨章链接。
- 站点工程师提示：`assistant.js` 与 `main.js` 相互独立，删除助教脚本不影响任何既有组件；请求头装配纪律（OpenAI 兼容三家**只带** content-type+authorization，Anthropic 额外带 `anthropic-dangerous-direct-browser-access` 等三头）已在源码注释与自测中固化，改动前务必重跑自测。

## 17. 静态资源页组件（四页专用）

D18 承诺、D24 ⑥ 定规模的四个顶层静态页 `glossary.html` / `faq.html` / `reading-map.html` / `showcase.html`（与 `index.html` 同级）。

**这四页不是章节页**：不套八段式、不写 `data-chapter`、不进总进度、没有上一/下一章。本节组件**只在这四页使用**，章节正文里不要用。反过来，这四页可以正常使用第 2~13 节的全部通用组件（代码块、终端、callout、折叠、验收清单、表格等）。

### 17.1 静态页头部 `.page-header`

章节页用 `.chapter-header`，静态页用这个：

```html
<header class="page-header">
  <p class="page-eyebrow">参考资料 · 术语表</p>
  <h1>术语表</h1>
  <p class="page-lead">一句话说明这一页是什么。</p>
</header>
```

### 17.2 资源页入口卡片 `.link-cards` / `.link-card`（**空容器，JS 生成**）

```html
<div data-resource-cards></div>              <!-- 四页全列（首页用） -->
<div data-resource-cards="others"></div>     <!-- 排除当前页（四页互链用） -->
```

- 卡片内容取自 `main.js` 的 `RESOURCES` 常量（slug / 标记字 / 标题 / 一句话说明），**不要手写卡片**；
- 增删资源页或改标题：改 `RESOURCES` 一处，首页、四页互链、侧边栏「参考资料」分组同步生效。

### 17.3 术语表 `.glossary-*`（glossary.html）

页面骨架（工具条 + 空状态 + 分组容器）已由 site-engineer 立好，**chapter-author 只往分组里加词条**：

```html
<section class="glossary-group" id="g-grp-core">
  <h2>1. 内核与主循环</h2>

  <article class="glossary-item" id="g-agent-loop" data-alias="主循环 agentic loop">
    <h3 class="g-term">
      <span class="g-zh">Agent 主循环</span>
      <span class="g-en">agent loop</span>
    </h3>
    <p class="g-def">一句话定义 + 一句话「在本课的具体所指」。</p>
    <p class="g-src">出处：<a href="./chapters/ch02-agent-loop.html">ch02 最小 Agent Loop</a></p>
  </article>
</section>
```

| 元素 | 规则 |
|---|---|
| `.glossary-item` 的 `id` | **必填、全页唯一**，格式 `g-<英文名 kebab-case>`。它是本条的直链锚点（`glossary.html#g-agent-loop`），发布后不要再改 |
| `data-alias` | 可选。不显示但参与检索的别名/同义词/旧译名，空格分隔 |
| `.g-term` / `.g-zh` / `.g-en` | 标题行；中英各一个 `<span>`。无通行中译的术语（MCP、hook）可只留英文，不要硬造译名 |
| `.g-def` | 1~3 句。行内可用 `<code>`、`<strong>`；**不放**代码块、callout、表格、图示 |
| `.g-src` | 1~3 个首要出处章节链接，用「 · 」分隔。**本页在站点根目录，链接前缀是 `./chapters/`**（不是 `../chapters/`） |
| `.g-todo` | 待填占位标记（黄底）。填完定义后**删掉这个 class** |
| 锚点符号 `#` | 由 `main.js` 自动注入到 `.g-term` 末尾，**不要手写** |

- 分组 `<section class="glossary-group">` 与其 `<h2>` 的 id 由 site-engineer 固定，**不要增删分组或改 id**（右侧 TOC 与跨页链接依赖）；
- 顶部工具条的实时检索匹配「中文名 + 英文名 + 释义 + 出处 + `data-alias`」，命中为零的分组会连同其 TOC 条目一起隐藏；
- 「共 N 条」由 JS 自动统计，可用它自查规模是否落在 D24 ⑥ 的 60~80 条区间；
- 同一术语只立一条；别的分组要提及时用 `<a href="#g-xxx">` 指回来。

### 17.4 FAQ `.faq-list` / `details.faq-item`（faq.html）

```html
<div class="faq-list">
  <details class="faq-item" id="q-node-version">
    <summary>问题原句（用学员会说的话）</summary>
    <div class="faq-a">
      <p>答案正文，可多段。</p>
      <p class="faq-src">出处：<a href="./chapters/ch11-data-analysis.html">ch11 方向二：数据分析</a> · ch11 Gate 3 审校记录</p>
    </div>
  </details>
</div>
```

- `id` **必填、全页唯一**，格式 `q-xxx`；它是直链锚点，且带 hash 打开页面时该条会**自动展开**；
- `.faq-a` 包裹 div 必须保留（控制内边距）；`.faq-src` 出处行放在 `.faq-a` 最后；
- 内部可放 `<p>`/`<ul>`/行内 `<code>`，也可放 `.code-block`、`.terminal`、`.callout`；**不要**在 `.faq-a` 里再嵌 `<details>`（`.collapse` / `.exercise` 都不行）；
- 默认全部折叠，不要加 `open`；锚点符号 `#` 由 JS 注入到 `<summary>`，**不要手写**；
- `.faq-todo` 是待填占位标记（黄底），填完删掉。

### 17.5 延伸阅读地图 `.rm-*`（reading-map.html）

```html
<h2 id="rm-ch02">ch02 最小 Agent Loop</h2>
<p class="rm-meta">基础篇 · 3 条 · <a href="./chapters/ch02-agent-loop.html#sec-quiz">前往本章第 8 节</a></p>
<ul class="rm-list">
  <li><a href="https://example.com/x" target="_blank" rel="noopener">条目标题</a><span class="rm-host">example.com</span><br>
    <span class="rm-note">原章节里那句一句话说明，原样照抄。</span></li>
</ul>
```

- 本页是**机械汇总**：标题、链接、说明必须与章节第 8.3 节逐字一致，不改写、不增删；
- 新章节完稿后按同样格式追加一节，`.rm-meta` 的条数要跟着更新。

### 17.6 毕业项目展示 `.showcase-*`（showcase.html）

```html
<div class="showcase-grid">
  <div class="showcase-slot">
    <span class="slot-mark">＋</span>
    <span class="slot-title">虚位以待</span>
    <span class="slot-note">第一个方向</span>
  </div>
</div>
```

收录一份真实作品时，把一个 `.showcase-slot` 替换为 `.showcase-card`：

```html
<div class="showcase-card">
  <div class="sc-top">
    <span class="sc-dir">direction/方向包目录名</span>
    <span class="badge badge-published sc-badge">evals 通过数/总数</span>
  </div>
  <p class="sc-title">作品名</p>
  <p class="sc-desc">一句话定位。</p>
  <p class="sc-meta">作者 · 内核零改动 · 基于 v1.0</p>
</div>
```

- **不得放置虚构作品**：未收录真实投稿前，展示区只放 `.showcase-slot` 空位；
- 页面已有的示例卡片一律带「示例位」字样并收在折叠里，不要把它当成真实条目搬到展示区。
