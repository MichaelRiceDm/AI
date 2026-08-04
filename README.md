# AI 创作工作区

个人 AI 创作与开发工作区，统一管理设计文档、演示页面、实现代码与共享美术资产。
协作流程与目录约定见 [AGENTS.md](AGENTS.md)。

## 目录结构

```
D:\AI
├── AGENTS.md                  # 协作工作流规范（任务分级 / 需求文档 / Review 循环）
├── README.md                  # 本文件
├── .gitignore
├── Asset/                     # 全局共享美术资产（含来源与许可说明）
│   ├── README.md              # 资产清单、来源与版权提示
│   └── openmoji/              # OpenMoji 开源表情图集（CC BY-SA 4.0）
├── agent-from-scratch/        # 《从零构建 AI Agent》课程
│   ├── chapters/              # 章节正文（HTML）
│   ├── code/                  # 各章代码快照（ch01~ch11 + final）
│   └── 课程设计文档.md         # 课程设计唯一权威记录
├── ai-game-showcase/          # 20 种风格 · AI 与游戏创意展（HTML 展示页）
├── MyAgent/                   # 极简 Agent 示例（Node/TS）
├── docs/                      # 设计文档（仅 Markdown），按项目分目录
│   └── life-dashboard/        # 生活仪表盘：底座内核 / 界面设计
├── demo-html/                 # 演示页面（HTML/CSS/JS），按项目分目录
│   └── life-dashboard/        # 生活仪表盘原型 + 20 套主题
└── project/                   # 项目实现代码，按项目分目录
    └── life-dashboard/        # 生活仪表盘实现（待开工）
```

## 项目一览

| 项目 | 位置 | 说明 |
|---|---|---|
| 从零构建 AI Agent | `agent-from-scratch/` | 手写极简内核（miniharness v1.0，821 行）+ 13 章课程 + 高级篇两方向（ch10 代码编程 / ch11 数据分析），附 evals 评测集 |
| AI 与游戏创意展 | `ai-game-showcase/` | 20 种风格的 HTML 创意展示页 + 本地 server |
| MyAgent | `MyAgent/` | Node/TS 极简 Agent 示例 |
| 生活仪表盘 | `docs/`、`demo-html/`、`project/` | 设计文档与原型（20 套主题）就绪，实现代码待开工 |
| 美术资产库 | `Asset/` | OpenMoji 黑白线条 SVG（53 个，CC BY-SA 4.0） |

## 协作约定

- 任务分级与工作流见 [AGENTS.md](AGENTS.md)：简单任务与内容创作直接完成；Coding 项目先出需求文档，用户确认后再实现。
- 新文件必须按目录约定落位：设计文档 → `docs/<项目名>/`，演示页 → `demo-html/<项目名>/`，实现代码 → `project/<项目名>/`。
- 美术资产统一放 `Asset/`，新增素材需附来源与许可说明。

## 仓库

- 远端：https://github.com/MichaelRiceDm/AI（私有）
- 主分支：main
