// evals/tasks/index.ts —— 评测任务总清单（第 09 章新增，第 12 章合并为全集）
//
// 21 个任务：问答类 5 个（qa.ts）+ 修改类 5 个（modify.ts）+ 行为类 4 个（behavior.ts）
// + 代码编程类 2 个（coding.ts，来自 ch10）+ 数据分析类 5 个（data.ts，来自 ch11）。
//
// ch10 与 ch11 的快照各只带自己那一类（14 + 2 / 14 + 5），统稿版把两类并进同一份清单，
// 于是 `npm run eval` 一条命令就能把基座与两个方向的能力一起验一遍。
// 自建方向包的任务也加在这里：一行 import 加一段展开——见 directions/_template/evals/tasks.ts。

import { behaviorTasks } from "./behavior.js";
import { codingTasks } from "./coding.js";
import { dataTasks } from "./data.js";
import { modifyTasks } from "./modify.js";
import { qaTasks } from "./qa.js";

export const ALL_TASKS = [...qaTasks, ...modifyTasks, ...behaviorTasks, ...codingTasks, ...dataTasks];
