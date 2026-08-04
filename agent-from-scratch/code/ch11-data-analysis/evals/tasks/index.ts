// evals/tasks/index.ts —— 评测任务总清单（第 09 章新增，第 11 章追加 data 类）
//
// 19 个任务：问答类 5 个（qa.ts）+ 修改类 5 个（modify.ts）+ 行为类 4 个（behavior.ts）
// + 数据分析类 5 个（data.ts，第 11 章 · 方向二新增，与 ch09 三类呼应）。
//
// 与 ch10 的差别：本快照只装配方向二，因此不含 ch10 的 coding 类任务——两个方向包
// 平行独立，各自带各自的方向扩展与评测任务。

import { behaviorTasks } from "./behavior.js";
import { dataTasks } from "./data.js";
import { modifyTasks } from "./modify.js";
import { qaTasks } from "./qa.js";

export const ALL_TASKS = [...qaTasks, ...modifyTasks, ...behaviorTasks, ...dataTasks];
