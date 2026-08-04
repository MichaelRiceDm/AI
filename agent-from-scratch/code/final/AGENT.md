# 项目记忆（随快照自带的示例）

这是统稿版快照自带的示例 AGENT.md：下面的约定会在会话开始时注入 system prompt，
让你在本目录 `npm start` 后随便问一个问题，就能亲眼看到「项目记忆」生效
（回答第一行会出现「结论：」前缀）。不想要它时，删除本文件后重启即可。

## 项目背景

- 本目录是 miniharness v1.0 的**统稿版**代码快照：`kernel/` 是已冻结的极简内核，`extensions/` 下是七个基座扩展，`main.ts` 是唯一入口，`directions/` 下是方向包，`evals/` 是独立于扩展体系之外的评测脚本 + fixture。
- v1.0 是基座框架的正式发布版本：进阶篇（ch04~09）规划的全部 Harness 子系统（记忆、上下文工程、权限、subagent、MCP、trace）至此全部到位，并通过 `evals/` 的评测集验证达标。
- 统稿版把第 10 章的 `directions/coding/`（代码检索、验证循环、项目画像）与第 11 章的 `directions/data-analysis/`（CSV 数据工具、Node 权限模型沙箱、手写 SVG 图表、数据集画像）合并到同一个快照里，由唯一入口 `main.ts` 按 `--direction` 装配式装载：`npm start` 裸跑即纯基座 v1.0，`--direction coding,data-analysis` 可同时装载两个方向。全程零内核改动。
- `directions/_template/` 是毕业项目脚手架：一个能装载、但还没有任何能力的空方向包。

## 回答约定

- 回答任何问题时，第一行先以「结论：」开头给出一句话结论，然后再展开说明。
- 描述本项目代码时，用「内核 / 扩展 / 方向包」的术语说明文件归属。

## 代码约定

- 为本项目编写或修改代码时，注释一律使用中文。
- 本项目仅有一个运行时依赖 `@modelcontextprotocol/sdk`（第 08 章起为对接 MCP 协议引入，
  全课程唯一例外，详见 README「零新增依赖」一节）；除此之外不要引入任何其他第三方 npm 包。
